import 'server-only';
import mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { getSession, UnauthenticatedError } from '@/lib/auth/session';
import { withConnection } from '@/lib/db/connection';
import { baseOptions } from '@/lib/db/pool-registry';
import { DdlError } from '@/lib/db/exec-ddl';
import { quoteId } from '@/lib/schema/ddl';
import {
  PRIVILEGE_INFO, TABLE_PRIV_NAMES, unescapeDbPattern, type AccountDetails, type AccountRef, type PrivilegeCatalog, type PrivLevel,
} from './users-shared';

const str = (v: unknown) => (v == null ? '' : Buffer.isBuffer(v) ? v.toString('utf8') : String(v));

/** mysql.user / mysql.db column → privilege keyword. Only columns that exist on this server are used. */
const COLUMN_PRIV: Record<string, string> = {
  Select_priv: 'SELECT', Insert_priv: 'INSERT', Update_priv: 'UPDATE', Delete_priv: 'DELETE',
  Create_priv: 'CREATE', Drop_priv: 'DROP', Reload_priv: 'RELOAD', Shutdown_priv: 'SHUTDOWN',
  Process_priv: 'PROCESS', File_priv: 'FILE', References_priv: 'REFERENCES', Index_priv: 'INDEX',
  Alter_priv: 'ALTER', Show_db_priv: 'SHOW DATABASES', Super_priv: 'SUPER',
  Create_tmp_table_priv: 'CREATE TEMPORARY TABLES', Lock_tables_priv: 'LOCK TABLES', Execute_priv: 'EXECUTE',
  Repl_slave_priv: 'REPLICATION SLAVE', Repl_client_priv: 'REPLICATION CLIENT', Create_view_priv: 'CREATE VIEW',
  Show_view_priv: 'SHOW VIEW', Create_routine_priv: 'CREATE ROUTINE', Alter_routine_priv: 'ALTER ROUTINE',
  Create_user_priv: 'CREATE USER', Event_priv: 'EVENT', Trigger_priv: 'TRIGGER',
  Create_tablespace_priv: 'CREATE TABLESPACE', Create_role_priv: 'CREATE ROLE', Drop_role_priv: 'DROP ROLE',
  Delete_history_priv: 'DELETE HISTORY',
};

/* ---------------- SQL building ---------------- */

/** 'user'@'host' as a string literal pair (escaped by mysql2; NO_BACKSLASH_ESCAPES is cleared on our connection). */
export const account = (a: AccountRef) => `${mysql.escape(a.user)}@${mysql.escape(a.host)}`;


export function grantTarget(level: PrivLevel, db?: string, table?: string): string {
  if (level === 'global') return '*.*';
  if (level === 'database') return `${quoteId(db!)}.*`; // db is the stored pattern (wildcards already escaped)
  return `${quoteId(db!)}.${quoteId(table!)}`;
}

/** A statement to run plus what the user is shown (passwords masked). */
export interface Stmt {
  sql: string;
  shown: string;
}
export const plain = (sql: string): Stmt => ({ sql, shown: sql });

export function passwordClause(password: string | null): { sql: string; shown: string } {
  if (password === null || password === '') return { sql: "IDENTIFIED BY ''", shown: "IDENTIFIED BY ''" };
  return { sql: `IDENTIFIED BY ${mysql.escape(password)}`, shown: "IDENTIFIED BY '***'" };
}

/** GRANT / REVOKE statements that turn `current` into `wanted` (static privileges only; GRANT OPTION separately). */
export function diffGrants(
  target: string,
  who: string,
  current: { privs: string[]; grantOption: boolean },
  wanted: { privs: string[]; grantOption: boolean },
): Stmt[] {
  const add = wanted.privs.filter((p) => !current.privs.includes(p));
  const remove = current.privs.filter((p) => !wanted.privs.includes(p));
  const out: Stmt[] = [];
  if (remove.length) out.push(plain(`REVOKE ${remove.join(', ')} ON ${target} FROM ${who}`));
  if (current.grantOption && !wanted.grantOption) out.push(plain(`REVOKE GRANT OPTION ON ${target} FROM ${who}`));
  if (add.length || (wanted.grantOption && !current.grantOption)) {
    out.push(
      plain(
        `GRANT ${add.length ? add.join(', ') : 'USAGE'} ON ${target} TO ${who}${wanted.grantOption && !current.grantOption ? ' WITH GRANT OPTION' : ''}`,
      ),
    );
  }
  return out;
}

/* ---------------- Reading ---------------- */

async function columnsOf(c: mysql.Connection | mysql.PoolConnection, table: string): Promise<string[] | null> {
  try {
    const [rows] = await c.query<RowDataPacket[]>(`SHOW COLUMNS FROM mysql.${table}`);
    return rows.map((r) => str(r.Field));
  } catch {
    return null;
  }
}

function sortByInfo(privs: string[]) {
  const order = Object.keys(PRIVILEGE_INFO);
  return [...privs].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** Which privileges this server knows at each level. Null when mysql.* can't be read. */
export async function getPrivilegeCatalog(): Promise<PrivilegeCatalog | null> {
  return withConnection(null, async (c) => {
    const userCols = await columnsOf(c, 'user');
    const dbCols = await columnsOf(c, 'db');
    if (!userCols || !dbCols) return null;
    const pick = (cols: string[]) => sortByInfo(cols.filter((k) => k in COLUMN_PRIV).map((k) => COLUMN_PRIV[k]));
    const [[ver]] = await c.query<RowDataPacket[]>('SELECT VERSION() AS v');
    const mariadb = /mariadb/i.test(str(ver?.v));
    return {
      global: pick(userCols),
      database: pick(dbCols),
      table: TABLE_PRIV_NAMES.filter((p) => mariadb || p !== 'DELETE HISTORY'),
    };
  });
}

export async function getCurrentAccount(): Promise<AccountRef> {
  return withConnection(null, async (c) => {
    const [[r]] = await c.query<RowDataPacket[]>('SELECT CURRENT_USER() AS u');
    const s = str(r?.u);
    const at = s.lastIndexOf('@');
    return { user: s.slice(0, at), host: s.slice(at + 1) };
  });
}

/** Locked accounts: MySQL has mysql.user.account_locked, MariaDB keeps it in mysql.global_priv JSON. */
export async function lockedAccounts(c: mysql.PoolConnection | mysql.Connection): Promise<Set<string>> {
  const key = (u: unknown, h: unknown) => `${str(u)}@${str(h)}`;
  try {
    const [rows] = await c.query<RowDataPacket[]>(
      "SELECT User, Host FROM mysql.global_priv WHERE JSON_EXTRACT(Priv, '$.account_locked') = true",
    );
    return new Set(rows.map((r) => key(r.User, r.Host)));
  } catch {
    /* not MariaDB */
  }
  try {
    const [rows] = await c.query<RowDataPacket[]>("SELECT User, Host FROM mysql.user WHERE account_locked = 'Y'");
    return new Set(rows.map((r) => key(r.User, r.Host)));
  } catch {
    return new Set();
  }
}

export async function accountExists(a: AccountRef): Promise<boolean> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>('SELECT 1 FROM mysql.user WHERE User = ? AND Host = ?', [a.user, a.host]);
    return rows.length > 0;
  });
}

/** Everything the edit page needs about one account. Null if it doesn't exist (or mysql.* is unreadable). */
export async function getAccountDetails(a: AccountRef): Promise<AccountDetails | null> {
  return withConnection(null, async (c) => {
    let user: RowDataPacket | undefined;
    try {
      [[user]] = await c.query<RowDataPacket[]>('SELECT * FROM mysql.user WHERE User = ? AND Host = ?', [a.user, a.host]);
    } catch {
      return null;
    }
    if (!user) return null;
    const global = sortByInfo(Object.keys(COLUMN_PRIV).filter((k) => str(user![k]) === 'Y').map((k) => COLUMN_PRIV[k]));

    const [dbRows] = await c.query<RowDataPacket[]>('SELECT * FROM mysql.db WHERE User = ? AND Host = ? ORDER BY Db', [a.user, a.host]);
    const databases = dbRows.map((r) => ({
      pattern: str(r.Db),
      name: unescapeDbPattern(str(r.Db)),
      wildcard: /(^|[^\\])[_%]/.test(str(r.Db)),
      privileges: sortByInfo(Object.keys(COLUMN_PRIV).filter((k) => str(r[k]) === 'Y').map((k) => COLUMN_PRIV[k])),
      grantOption: str(r.Grant_priv) === 'Y',
    }));

    const [tRows] = await c.query<RowDataPacket[]>(
      'SELECT Db, Table_name, Table_priv, Column_priv FROM mysql.tables_priv WHERE User = ? AND Host = ? ORDER BY Db, Table_name',
      [a.user, a.host],
    );
    const tables = tRows.map((r) => {
      const set = str(r.Table_priv).split(',').filter(Boolean);
      const privs = set
        .map((p) => (p.toLowerCase() === 'delete versioning rows' ? 'DELETE HISTORY' : p.toUpperCase()))
        .filter((p) => p !== 'GRANT');
      return {
        database: str(r.Db),
        table: str(r.Table_name),
        privileges: TABLE_PRIV_NAMES.filter((p) => privs.includes(p)),
        grantOption: set.some((p) => p.toLowerCase() === 'grant'),
        columnPrivileges: str(r.Column_priv),
      };
    });

    let createUser = '';
    try {
      const [[row]] = await c.query<RowDataPacket[]>(`SHOW CREATE USER ${account(a)}`);
      createUser = str(Object.values(row ?? {})[0]);
    } catch {
      /* older servers */
    }
    const locked = /\bACCOUNT LOCK\b/i.test(createUser) || (await lockedAccounts(c)).has(`${a.user}@${a.host}`);
    const auth = str(user.authentication_string ?? user.Password);
    const plugin = str(user.plugin);

    return {
      user: a.user,
      host: a.host,
      hasPassword: auth !== '' && auth !== 'invalid',
      plugin,
      locked,
      global,
      globalGrantOption: str(user.Grant_priv) === 'Y',
      databases,
      tables,
    };
  });
}

/** Database names to offer for new database-level grants (system schemas included: phpMyAdmin offers them too). */
export async function listDatabaseNames(): Promise<string[]> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>('SHOW DATABASES');
    return rows.map((r) => str(Object.values(r)[0]));
  });
}

/* ---------------- Running ---------------- */

/**
 * Runs account statements on a dedicated connection. Clears NO_BACKSLASH_ESCAPES so the literals
 * built with mysql.escape() mean exactly what they say. Stops at the first error and reports which
 * statement failed (with passwords still masked).
 */
export async function runAccountStatements(stmts: Stmt[]): Promise<{ sql: string[]; elapsedMs: number }> {
  const cfg = await getSession();
  if (!cfg) throw new UnauthenticatedError();
  let conn: mysql.Connection | undefined;
  const t0 = performance.now();
  let current: Stmt | undefined;
  const done: string[] = [];
  try {
    conn = await mysql.createConnection(baseOptions(cfg));
    await conn.query("SET SESSION sql_mode = REPLACE(@@SESSION.sql_mode, 'NO_BACKSLASH_ESCAPES', '')");
    for (const s of stmts) {
      current = s;
      await conn.query(s.sql);
      done.push(s.shown);
    }
    return { sql: done, elapsedMs: Math.round(performance.now() - t0) };
  } catch (err) {
    const e = err as { code?: string; errno?: number; sqlMessage?: string; message?: string };
    const msg = e.sqlMessage ? `#${e.errno} - ${e.sqlMessage}` : (e.message ?? 'Statement failed');
    const prefix = done.length ? `${done.length} of ${stmts.length} statement(s) ran before this error. ` : '';
    throw new DdlError(prefix + msg, e.code, current?.shown);
  } finally {
    await conn?.end().catch(() => conn?.destroy());
  }
}
