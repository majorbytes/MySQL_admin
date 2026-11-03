import 'server-only';
import mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';
import { getSession, UnauthenticatedError } from '@/lib/auth/session';
import { quoteId } from '@/lib/schema/ddl';
import { baseOptions } from './pool-registry';
import { DdlError } from './exec-ddl';

/*
 * Rename / copy a whole database the way phpMyAdmin does it. MySQL has no RENAME DATABASE, so:
 *
 *   Rename: CREATE DATABASE new → RENAME TABLE old.t TO new.t (metadata only, no data copy)
 *           → recreate views, triggers, routines, events in new → optionally move privileges
 *           → DROP DATABASE old (only if every step succeeded).
 *   Copy:   CREATE DATABASE new → SHOW CREATE TABLE replayed in new (keeps FKs/indexes)
 *           → INSERT … SELECT → recreate views, triggers, routines, events.
 *
 * Everything is planned first (read-only), so the UI can show the exact statements before
 * anything runs; execution re-plans against the live schema.
 */

export type CopyMode = 'structure' | 'data' | 'both';

export interface CopyOptions {
  mode: CopyMode;
  createDatabase: boolean;
  dropExisting: boolean; // "Add DROP TABLE / DROP VIEW"
  keepAutoIncrement: boolean; // "Add AUTO_INCREMENT value"
  adjustPrivileges: boolean; // grant the same users the same rights on the copy
}

type StepKind = 'ddl' | 'view' | 'privileges' | 'session';
export interface Step {
  sql: string;
  kind: StepKind;
  /** sql_mode the object was created under (triggers/routines/events) */
  sqlMode?: string;
}

export interface Plan {
  steps: Step[];
  warnings: string[];
}

const q = quoteId;
const str = (v: unknown) => (v == null ? '' : String(v));
const DEFINER = /\s+DEFINER\s*=\s*(?:`(?:[^`]|``)*`|'(?:[^']|'')*'|[^\s@]+)@(?:`(?:[^`]|``)*`|'(?:[^']|'')*'|[^\s]+)/i;
/** DEFINER would require SUPER/SET_USER_ID and usually names a user that doesn't matter here. */
const stripDefiner = (sql: string) => sql.replace(DEFINER, '');
/** `old`.`x` → `new`.`x` (MySQL qualifies view bodies with the schema; MariaDB usually doesn't). */
const requalify = (sql: string, from: string, to: string) => sql.split(`${q(from)}.`).join(`${q(to)}.`);
const escapeGrantDb = (db: string) => db.replace(/[\\_%]/g, '\\$&');

async function open(): Promise<mysql.Connection> {
  const cfg = await getSession();
  if (!cfg) throw new UnauthenticatedError();
  const conn = await mysql.createConnection(baseOptions(cfg));
  await conn.query('SET SESSION lock_wait_timeout = 10');
  return conn;
}

async function rows(conn: mysql.Connection, sql: string, params: unknown[] = []): Promise<RowDataPacket[]> {
  const [r] = await conn.query<RowDataPacket[]>(sql, params);
  return r;
}

interface Inventory {
  collation: string;
  tables: string[];
  views: string[];
  warnings: string[];
  triggers: { name: string; sql: string; sqlMode: string }[];
  routines: { name: string; type: 'PROCEDURE' | 'FUNCTION'; sql: string; sqlMode: string }[];
  events: { name: string; sql: string; sqlMode: string }[];
}

async function inventory(conn: mysql.Connection, db: string): Promise<Inventory> {
  const [schema] = await rows(conn, 'SELECT DEFAULT_COLLATION_NAME AS c FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [db]);
  if (!schema) throw new DdlError(`Database "${db}" not found`);
  const all = await rows(conn, 'SELECT TABLE_NAME AS n, TABLE_TYPE AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME', [db]);
  const warnings: string[] = [];

  const triggers: Inventory['triggers'] = [];
  for (const t of await rows(conn, `SHOW TRIGGERS FROM ${q(db)}`)) {
    const [c] = await rows(conn, `SHOW CREATE TRIGGER ${q(db)}.${q(str(t.Trigger))}`);
    triggers.push({ name: str(t.Trigger), sql: stripDefiner(str(c['SQL Original Statement'])), sqlMode: str(c.sql_mode) });
  }

  const routines: Inventory['routines'] = [];
  for (const type of ['PROCEDURE', 'FUNCTION'] as const) {
    for (const r of await rows(conn, `SHOW ${type} STATUS WHERE Db = ?`, [db])) {
      const [c] = await rows(conn, `SHOW CREATE ${type} ${q(db)}.${q(str(r.Name))}`);
      const body = str(c[type === 'PROCEDURE' ? 'Create Procedure' : 'Create Function']);
      if (!body) {
        warnings.push(`Skipped ${type.toLowerCase()} ${r.Name}: no privilege to read its definition.`);
        continue;
      }
      routines.push({ name: str(r.Name), type, sql: stripDefiner(body), sqlMode: str(c.sql_mode) });
    }
  }

  const events: Inventory['events'] = [];
  try {
    for (const e of await rows(conn, `SHOW EVENTS FROM ${q(db)}`)) {
      const [c] = await rows(conn, `SHOW CREATE EVENT ${q(db)}.${q(str(e.Name))}`);
      events.push({ name: str(e.Name), sql: stripDefiner(str(c['Create Event'])), sqlMode: str(c.sql_mode) });
    }
  } catch {
    warnings.push('Events were skipped (the EVENT privilege is needed to read them).');
  }

  return {
    collation: str(schema.c),
    tables: all.filter((r) => str(r.t) === 'BASE TABLE').map((r) => str(r.n)),
    views: all.filter((r) => str(r.t) === 'VIEW').map((r) => str(r.n)),
    warnings,
    triggers,
    routines,
    events,
  };
}

async function viewSql(conn: mysql.Connection, src: string, view: string, dst: string): Promise<string> {
  const [c] = await rows(conn, `SHOW CREATE VIEW ${q(src)}.${q(view)}`);
  return requalify(stripDefiner(str(c['Create View'])), src, dst);
}

/** Objects that live in the database rather than in a table: recreated with USE dst. */
function programSteps(inv: Inventory, dst: string, dropExisting: boolean): Step[] {
  const steps: Step[] = [{ sql: `USE ${q(dst)}`, kind: 'session' }];
  for (const t of inv.triggers) {
    if (dropExisting) steps.push({ sql: `DROP TRIGGER IF EXISTS ${q(t.name)}`, kind: 'ddl' });
    steps.push({ sql: t.sql, kind: 'ddl', sqlMode: t.sqlMode });
  }
  for (const r of inv.routines) {
    if (dropExisting) steps.push({ sql: `DROP ${r.type} IF EXISTS ${q(r.name)}`, kind: 'ddl' });
    steps.push({ sql: r.sql, kind: 'ddl', sqlMode: r.sqlMode });
  }
  for (const e of inv.events) {
    if (dropExisting) steps.push({ sql: `DROP EVENT IF EXISTS ${q(e.name)}`, kind: 'ddl' });
    steps.push({ sql: e.sql, kind: 'ddl', sqlMode: e.sqlMode });
  }
  return steps;
}

async function dbExists(conn: mysql.Connection, db: string): Promise<boolean> {
  return (await rows(conn, 'SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [db])).length > 0;
}

const GRANT_TABLES = ['db', 'tables_priv', 'columns_priv', 'procs_priv'] as const;

/**
 * Copy: duplicate every grant row on the old database under the new name. Grant tables differ
 * between MySQL and MariaDB versions, so rows go through a temporary copy of the table instead
 * of a hard-coded column list. Both the plain and the wildcard-escaped (cphr\_www) forms match.
 */
function copyPrivilegeSteps(src: string, dst: string): Step[] {
  const from = [src, escapeGrantDb(src)].map((d) => mysql.escape(d)).join(', ');
  const rename = `IF(Db = ${mysql.escape(src)}, ${mysql.escape(dst)}, ${mysql.escape(escapeGrantDb(dst))})`;
  const steps: Step[] = [];
  for (const t of GRANT_TABLES) {
    const tmp = `dbx_priv_${t}`;
    steps.push(
      { sql: `CREATE TEMPORARY TABLE ${tmp} AS SELECT * FROM mysql.${t} WHERE Db IN (${from})`, kind: 'privileges' },
      { sql: `UPDATE ${tmp} SET Db = ${rename}`, kind: 'privileges' },
      { sql: `INSERT IGNORE INTO mysql.${t} SELECT * FROM ${tmp}`, kind: 'privileges' },
      { sql: `DROP TEMPORARY TABLE ${tmp}`, kind: 'privileges' },
    );
  }
  steps.push({ sql: 'FLUSH PRIVILEGES', kind: 'privileges' });
  return steps;
}

export async function planCopy(conn: mysql.Connection, src: string, dst: string, o: CopyOptions): Promise<Plan> {
  const inv = await inventory(conn, src);
  const exists = await dbExists(conn, dst);
  if (!exists && !o.createDatabase) throw new DdlError(`Database "${dst}" doesn't exist (tick "CREATE DATABASE before copying").`);
  const steps: Step[] = [];
  if (o.createDatabase) steps.push({ sql: `CREATE DATABASE IF NOT EXISTS ${q(dst)} COLLATE ${inv.collation}`, kind: 'ddl' });
  steps.push({ sql: 'SET FOREIGN_KEY_CHECKS = 0', kind: 'session' }, { sql: `USE ${q(dst)}`, kind: 'session' });

  const generated = new Map<string, Set<string>>();
  for (const r of await rows(conn, "SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND GENERATION_EXPRESSION IS NOT NULL AND GENERATION_EXPRESSION <> ''", [src])) {
    generated.set(str(r.t), (generated.get(str(r.t)) ?? new Set()).add(str(r.c)));
  }

  for (const t of inv.tables) {
    if (o.mode !== 'data') {
      const [c] = await rows(conn, `SHOW CREATE TABLE ${q(src)}.${q(t)}`);
      let ddl = str(c['Create Table']);
      if (!o.keepAutoIncrement) ddl = ddl.replace(/\s+AUTO_INCREMENT=\d+/i, '');
      if (o.dropExisting) steps.push({ sql: `DROP TABLE IF EXISTS ${q(t)}`, kind: 'ddl' });
      steps.push({ sql: requalify(ddl, src, dst), kind: 'ddl' });
    }
    if (o.mode !== 'structure') {
      const cols = (await rows(conn, 'SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION', [src, t]))
        .map((r) => str(r.c))
        .filter((c) => !generated.get(t)?.has(c))
        .map(q)
        .join(', ');
      steps.push({ sql: `INSERT INTO ${q(dst)}.${q(t)} (${cols}) SELECT ${cols} FROM ${q(src)}.${q(t)}`, kind: 'ddl' });
    }
  }

  if (o.mode !== 'data') {
    for (const v of inv.views) {
      if (o.dropExisting) steps.push({ sql: `DROP VIEW IF EXISTS ${q(v)}`, kind: 'ddl' });
      steps.push({ sql: await viewSql(conn, src, v, dst), kind: 'view' });
    }
    steps.push(...programSteps(inv, dst, o.dropExisting));
  }
  steps.push({ sql: 'SET FOREIGN_KEY_CHECKS = 1', kind: 'session' });
  if (o.adjustPrivileges) steps.push(...copyPrivilegeSteps(src, dst));
  return { steps, warnings: inv.warnings };
}

export async function planRename(conn: mysql.Connection, src: string, dst: string, adjustPrivileges: boolean): Promise<Plan> {
  if (src === dst) throw new DdlError('The new name is the same as the current one.');
  if (await dbExists(conn, dst)) throw new DdlError(`Database "${dst}" already exists.`);
  const inv = await inventory(conn, src);
  const steps: Step[] = [{ sql: `CREATE DATABASE ${q(dst)} COLLATE ${inv.collation}`, kind: 'ddl' }];

  // RENAME TABLE refuses to move a table with triggers to another schema: drop, move, recreate
  for (const t of inv.triggers) steps.push({ sql: `DROP TRIGGER ${q(src)}.${q(t.name)}`, kind: 'ddl' });
  if (inv.tables.length) {
    steps.push({ sql: `RENAME TABLE ${inv.tables.map((t) => `${q(src)}.${q(t)} TO ${q(dst)}.${q(t)}`).join(', ')}`, kind: 'ddl' });
  }
  // Views can't be renamed across schemas either: recreate them in the new database
  steps.push({ sql: `USE ${q(dst)}`, kind: 'session' });
  for (const v of inv.views) steps.push({ sql: await viewSql(conn, src, v, dst), kind: 'view' });
  steps.push(...programSteps(inv, dst, false));

  if (adjustPrivileges) {
    for (const table of GRANT_TABLES) {
      steps.push({ sql: `UPDATE mysql.${table} SET Db = ${mysql.escape(dst)} WHERE Db = ${mysql.escape(src)}`, kind: 'privileges' });
      if (escapeGrantDb(src) !== src) {
        // Database-level grants may store the name with escaped wildcards (cphr\_www)
        steps.push({ sql: `UPDATE mysql.${table} SET Db = ${mysql.escape(escapeGrantDb(dst))} WHERE Db = ${mysql.escape(escapeGrantDb(src))}`, kind: 'privileges' });
      }
    }
    steps.push({ sql: 'FLUSH PRIVILEGES', kind: 'privileges' });
  }
  steps.push({ sql: `DROP DATABASE ${q(src)}`, kind: 'ddl' });
  return { steps, warnings: inv.warnings };
}

export interface RunResult {
  executed: string[];
  warnings: string[];
  elapsedMs: number;
}

/**
 * Runs a plan on one connection. View creation is retried until no progress, because views can
 * depend on other views. Stops at the first failing statement and reports what already ran.
 */
async function run(conn: mysql.Connection, plan: Plan, onFail?: (executed: string[]) => Promise<void>): Promise<RunResult> {
  const t0 = performance.now();
  const executed: string[] = [];
  const warnings = [...plan.warnings];
  const exec = async (s: Step) => {
    if (s.sqlMode !== undefined) {
      await conn.query('SET @dbx_mode = @@SESSION.sql_mode');
      await conn.query('SET SESSION sql_mode = ?', [s.sqlMode]);
    }
    try {
      await conn.query(s.sql);
    } finally {
      if (s.sqlMode !== undefined) await conn.query('SET SESSION sql_mode = @dbx_mode');
    }
    executed.push(s.sql);
  };
  let i = 0;
  let privilegesFailed = false;
  try {
    while (i < plan.steps.length) {
      const s = plan.steps[i];
      if (s.kind === 'view') {
        // Collect the consecutive block of view statements (with their DROP IF EXISTS) and retry
        let pending: Step[] = [];
        while (i < plan.steps.length && (plan.steps[i].kind === 'view' || /^DROP VIEW IF EXISTS/i.test(plan.steps[i].sql))) {
          const v = plan.steps[i++];
          if (v.kind === 'view') pending.push(v);
          else await exec(v);
        }
        while (pending.length) {
          const failed: Step[] = [];
          let lastError: unknown = null;
          for (const v of pending) {
            try {
              await exec(v);
            } catch (e) {
              if ((e as { errno?: number }).errno !== 1146) throw Object.assign(e as object, { failedSql: v.sql });
              failed.push(v);
              lastError = e;
            }
          }
          if (failed.length === pending.length) throw Object.assign(lastError as object, { failedSql: failed[0].sql });
          pending = failed;
        }
        continue;
      }
      if (s.kind === 'privileges' && privilegesFailed) {
        i++;
        continue;
      }
      try {
        await exec(s);
      } catch (e) {
        if (s.kind === 'privileges') {
          // Grants are best-effort: the copy/rename itself already succeeded
          privilegesFailed = true;
          warnings.push(`Privileges were not adjusted (${(e as { sqlMessage?: string }).sqlMessage ?? 'no access to the mysql schema'}).`);
          await conn.query('DROP TEMPORARY TABLE IF EXISTS ' + GRANT_TABLES.map((t) => `dbx_priv_${t}`).join(', ')).catch(() => {});
          i++;
          continue;
        }
        throw Object.assign(e as object, { failedSql: s.sql });
      }
      i++;
    }
  } catch (err) {
    await onFail?.(executed).catch(() => {});
    const e = err as { errno?: number; sqlMessage?: string; message?: string; failedSql?: string };
    const done = executed.filter((x) => !/^(USE|SET )/i.test(x)).length;
    throw new DdlError(
      `${e.sqlMessage ? `#${e.errno} - ${e.sqlMessage}` : (e.message ?? 'Statement failed')}` +
        (done ? ` (${done} statement${done === 1 ? '' : 's'} had already run; see the log below)` : ''),
      undefined,
      [...executed.filter((x) => !/^(USE|SET )/i.test(x)), `-- FAILED:\n${e.failedSql ?? ''}`].join(';\n'),
    );
  }
  return { executed: executed.filter((x) => !/^(USE|SET )/i.test(x)), warnings, elapsedMs: Math.round(performance.now() - t0) };
}

export async function withTransferConnection<T>(fn: (conn: mysql.Connection) => Promise<T>): Promise<T> {
  const conn = await open();
  try {
    return await fn(conn);
  } finally {
    await conn.end().catch(() => conn.destroy());
  }
}

export async function copyDatabase(src: string, dst: string, o: CopyOptions, dryRun: boolean): Promise<Plan | RunResult> {
  return withTransferConnection(async (conn) => {
    const plan = await planCopy(conn, src, dst, o);
    return dryRun ? plan : run(conn, plan);
  });
}

export async function renameDatabase(src: string, dst: string, adjustPrivileges: boolean, dryRun: boolean): Promise<Plan | RunResult> {
  return withTransferConnection(async (conn) => {
    const plan = await planRename(conn, src, dst, adjustPrivileges);
    if (dryRun) return plan;
    const inv = await inventory(conn, src);
    // If the move fails before tables leave the old database, put dropped triggers back
    return run(conn, plan, async (executed) => {
      if (executed.some((s) => s.startsWith('RENAME TABLE'))) return;
      await conn.query(`USE ${q(src)}`);
      for (const t of inv.triggers) {
        if (executed.includes(`DROP TRIGGER ${q(src)}.${q(t.name)}`)) {
          await conn.query('SET SESSION sql_mode = ?', [t.sqlMode]);
          await conn.query(t.sql);
        }
      }
      if (executed[0]?.startsWith('CREATE DATABASE')) await conn.query(`DROP DATABASE IF EXISTS ${q(dst)}`);
    });
  });
}
