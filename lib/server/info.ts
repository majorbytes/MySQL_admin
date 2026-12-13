import 'server-only';
import { lockedAccounts } from './users';
import type { RowDataPacket } from 'mysql2/promise';
import { withConnection } from '@/lib/db/connection';
import { getSession, UnauthenticatedError } from '@/lib/auth/session';

/*
 * Server-level metadata (the phpMyAdmin "Server" context): version/user info, databases with
 * sizes, status counters, variables, process list, user accounts and replication status.
 * Everything here is read-only and degrades gracefully when the user lacks privileges.
 */

const str = (v: unknown) => (v == null ? '' : String(v));

export interface ServerInfo {
  host: string;
  port: number;
  transport: string;
  serverType: 'MySQL' | 'MariaDB';
  version: string;
  versionComment: string;
  protocolVersion: string;
  currentUser: string;
  charset: string;
  collationConnection: string;
  ssl: string | null; // cipher when the connection is encrypted
}

export async function getServerInfo(): Promise<ServerInfo> {
  const cfg = await getSession();
  if (!cfg) throw new UnauthenticatedError();
  return withConnection(null, async (c) => {
    const [[r]] = await c.query<RowDataPacket[]>(
      `SELECT VERSION() AS version, @@version_comment AS comment, @@protocol_version AS protocol,
              CURRENT_USER() AS user, @@character_set_server AS charset, @@collation_connection AS coll`,
    );
    const [ssl] = await c.query<RowDataPacket[]>("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    const version = str(r.version);
    const local = ['localhost', '127.0.0.1', '::1'].includes(cfg.host);
    return {
      host: cfg.host,
      port: cfg.port,
      transport: local ? `${cfg.host} via TCP/IP` : `${cfg.host}:${cfg.port} via TCP/IP`,
      serverType: /mariadb/i.test(version) ? 'MariaDB' : 'MySQL',
      version,
      versionComment: str(r.comment),
      protocolVersion: str(r.protocol),
      currentUser: str(r.user),
      charset: str(r.charset),
      collationConnection: str(r.coll),
      ssl: str(ssl[0]?.Value) || null,
    };
  });
}

export interface DatabaseStats {
  name: string;
  collation: string;
  tables: number;
  rows: number;
  dataBytes: number;
  indexBytes: number;
}

/** SHOW DATABASES (privilege-filtered) joined with per-schema sizes from information_schema. */
export async function listDatabaseStats(): Promise<DatabaseStats[]> {
  return withConnection(null, async (c) => {
    const [dbs] = await c.query<RowDataPacket[]>('SHOW DATABASES');
    const [schemata] = await c.query<RowDataPacket[]>(
      'SELECT SCHEMA_NAME AS name, DEFAULT_COLLATION_NAME AS coll FROM information_schema.SCHEMATA',
    );
    const [sizes] = await c.query<RowDataPacket[]>(
      `SELECT TABLE_SCHEMA AS name, COUNT(*) AS tables, SUM(IFNULL(TABLE_ROWS,0)) AS \`rows\`,
              SUM(IFNULL(DATA_LENGTH,0)) AS data, SUM(IFNULL(INDEX_LENGTH,0)) AS idx
       FROM information_schema.TABLES GROUP BY TABLE_SCHEMA`,
    );
    const coll = new Map(schemata.map((r) => [str(r.name), str(r.coll)]));
    const size = new Map(sizes.map((r) => [str(r.name), r]));
    return dbs.map((d) => {
      const name = str(d.Database);
      const s = size.get(name);
      return {
        name,
        collation: coll.get(name) ?? '',
        tables: Number(s?.tables ?? 0),
        rows: Number(s?.rows ?? 0),
        dataBytes: Number(s?.data ?? 0),
        indexBytes: Number(s?.idx ?? 0),
      };
    });
  });
}

export interface CollationInfo {
  charset: string;
  collation: string;
  isDefault: boolean;
}

export async function listCollations(): Promise<CollationInfo[]> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>('SHOW COLLATION');
    return rows
      .map((r) => ({ charset: str(r.Charset), collation: str(r.Collation), isDefault: str(r.Default) === 'Yes' }))
      .filter((r) => r.charset) // MariaDB 10.10+ lists UCA-14 aliases with a NULL charset
      .sort((a, b) => a.charset.localeCompare(b.charset) || a.collation.localeCompare(b.collation));
  });
}

export async function getServerDefaultCollation(): Promise<string> {
  return withConnection(null, async (c) => {
    const [[r]] = await c.query<RowDataPacket[]>('SELECT @@collation_server AS c');
    return str(r.c);
  });
}

/** SHOW GLOBAL STATUS / VARIABLES as a plain map. */
export async function getGlobal(kind: 'STATUS' | 'VARIABLES'): Promise<Record<string, string>> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>(`SHOW GLOBAL ${kind}`);
    return Object.fromEntries(rows.map((r) => [str(r.Variable_name), str(r.Value)]));
  });
}

export interface ReplicationStatus {
  primary: Record<string, string> | null;
  replica: Record<string, string> | null;
}

export async function getReplicationStatus(): Promise<ReplicationStatus> {
  return withConnection(null, async (c) => {
    const first = async (sqls: string[]) => {
      for (const sql of sqls) {
        try {
          const [rows] = await c.query<RowDataPacket[]>(sql);
          return rows[0] ? Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, str(v)])) : null;
        } catch {
          // syntax renamed across versions (MySQL 8.4: BINARY LOG / REPLICA) or missing privilege
        }
      }
      return null;
    };
    return {
      primary: await first(['SHOW BINARY LOG STATUS', 'SHOW MASTER STATUS']),
      replica: await first(['SHOW REPLICA STATUS', 'SHOW SLAVE STATUS']),
    };
  });
}

export interface ProcessInfo {
  id: string;
  user: string;
  host: string;
  db: string | null;
  command: string;
  time: number;
  state: string;
  info: string | null;
}

export async function listProcesses(): Promise<{ processes: ProcessInfo[]; ownId: string }> {
  return withConnection(null, async (c) => {
    const [[own]] = await c.query<RowDataPacket[]>('SELECT CONNECTION_ID() AS id');
    const [rows] = await c.query<RowDataPacket[]>('SHOW FULL PROCESSLIST');
    return {
      ownId: str(own.id),
      processes: rows.map((r) => ({
        id: str(r.Id),
        user: str(r.User),
        host: str(r.Host),
        db: r.db == null ? null : str(r.db),
        command: str(r.Command),
        time: Number(r.Time ?? 0),
        state: str(r.State),
        info: r.Info == null ? null : str(r.Info),
      })),
    };
  });
}

export interface UserAccount {
  user: string;
  host: string;
  hasPassword: boolean;
  privileges: string; // "ALL PRIVILEGES" | "USAGE" | "SELECT, INSERT"
  grant: boolean;
  locked: boolean;
}

const PRIV_COLUMNS: [string, string][] = [
  ['Select_priv', 'SELECT'], ['Insert_priv', 'INSERT'], ['Update_priv', 'UPDATE'], ['Delete_priv', 'DELETE'],
  ['Create_priv', 'CREATE'], ['Drop_priv', 'DROP'], ['Reload_priv', 'RELOAD'], ['Shutdown_priv', 'SHUTDOWN'],
  ['Process_priv', 'PROCESS'], ['File_priv', 'FILE'], ['References_priv', 'REFERENCES'], ['Index_priv', 'INDEX'],
  ['Alter_priv', 'ALTER'], ['Show_db_priv', 'SHOW DATABASES'], ['Super_priv', 'SUPER'],
  ['Create_tmp_table_priv', 'CREATE TEMPORARY TABLES'], ['Lock_tables_priv', 'LOCK TABLES'], ['Execute_priv', 'EXECUTE'],
  ['Repl_slave_priv', 'REPLICATION SLAVE'], ['Repl_client_priv', 'REPLICATION CLIENT'], ['Create_view_priv', 'CREATE VIEW'],
  ['Show_view_priv', 'SHOW VIEW'], ['Create_routine_priv', 'CREATE ROUTINE'], ['Alter_routine_priv', 'ALTER ROUTINE'],
  ['Create_user_priv', 'CREATE USER'], ['Event_priv', 'EVENT'], ['Trigger_priv', 'TRIGGER'],
  ['Create_tablespace_priv', 'CREATE TABLESPACE'],
];

/** Reads mysql.user. Returns null when the current user can't read it (no SELECT on mysql.*). */
export async function listUserAccounts(): Promise<UserAccount[] | null> {
  return withConnection(null, async (c) => {
    let rows: RowDataPacket[];
    try {
      [rows] = await c.query<RowDataPacket[]>('SELECT * FROM mysql.user ORDER BY User, Host');
    } catch {
      return null;
    }
    const locked = await lockedAccounts(c);
    return rows.map((r) => {
      const granted = PRIV_COLUMNS.filter(([col]) => col in r).map(([col, name]) => [name, str(r[col]) === 'Y'] as const);
      const yes = granted.filter(([, v]) => v).map(([n]) => n);
      const privileges = yes.length === 0 ? 'USAGE' : yes.length === granted.length ? 'ALL PRIVILEGES' : yes.join(', ');
      const auth = str(r.authentication_string ?? r.Password);
      return {
        user: str(r.User),
        host: str(r.Host),
        hasPassword: auth !== '' && auth !== 'invalid',
        privileges,
        grant: str(r.Grant_priv) === 'Y',
        locked: locked.has(`${str(r.User)}@${str(r.Host)}`),
      };
    });
  });
}

/** Storage engines the server can create tables with (Support = YES | DEFAULT). Default first. */
export async function listEngines(): Promise<string[]> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>('SHOW ENGINES');
    return rows
      .filter((r) => ['YES', 'DEFAULT'].includes(str(r.Support).toUpperCase()))
      .sort((a, b) => Number(str(b.Support).toUpperCase() === 'DEFAULT') - Number(str(a.Support).toUpperCase() === 'DEFAULT'))
      .map((r) => str(r.Engine));
  });
}

/** When the server started, in the server's own clock/time zone (avoids app/DB clock skew). */
export async function getServerStartedAt(): Promise<string> {
  return withConnection(null, async (c) => {
    const [[r]] = await c.query<RowDataPacket[]>(
      "SELECT DATE_FORMAT(NOW() - INTERVAL (SELECT VARIABLE_VALUE FROM information_schema.GLOBAL_STATUS WHERE VARIABLE_NAME = 'UPTIME') SECOND, '%b %d, %Y at %h:%i %p') AS t",
    ).catch(() => [[{ t: '' }]] as unknown as [RowDataPacket[]]);
    return str(r?.t);
  });
}
