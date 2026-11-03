'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { RowDataPacket } from 'mysql2/promise';
import type { ActionResult } from '@/lib/db/types';
import { SYSTEM_SCHEMAS } from '@/lib/db/types';
import { listDatabases, withConnection } from '@/lib/db/connection';
import { DdlError, execDdl } from '@/lib/db/exec-ddl';
import { listCollations } from '@/lib/server/info';
import { listTables } from '@/lib/explorer/metadata';
import { quoteId } from '@/lib/schema/ddl';
import type { TableSummary } from '@/lib/explorer/types';
import { copyDatabase, renameDatabase, type CopyMode, type Plan, type RunResult } from '@/lib/db/database-transfer';

const dbName = z
  .string()
  .min(1, 'Enter a database name')
  .max(64, 'Max 64 characters')
  .refine((s) => s.trim() === s, 'No leading/trailing spaces')
  .refine((s) => !/[/\\.]/.test(s), 'Names cannot contain / \\ or .');
const collation = z.string().regex(/^[a-z0-9_]+$/i).max(64);

function fail(err: unknown): { ok: false; error: string; code?: string } {
  if (err instanceof DdlError) return { ok: false, error: err.message, code: err.code };
  if ((err as Error)?.name === 'UnauthenticatedError') return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  return { ok: false, error: (err as Error)?.message ?? 'Request failed' };
}

async function assertCollation(c: string) {
  if (!(await listCollations()).some((x) => x.collation === c)) throw new DdlError(`Unknown collation "${c}"`);
}

export async function createDatabaseAction(input: { name: string; collation: string | null }): Promise<ActionResult<{ sql: string }>> {
  const parsed = z.object({ name: dbName, collation: collation.nullable() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const { name, collation: coll } = parsed.data;
  try {
    if ((await listDatabases()).some((d) => d.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: `Database "${name}" already exists` };
    }
    if (coll) await assertCollation(coll);
    const sql = `CREATE DATABASE ${quoteId(name)}${coll ? ` COLLATE ${coll}` : ''}`;
    await execDdl(null, [sql]);
    revalidatePath('/', 'layout');
    return { ok: true, data: { sql } };
  } catch (e) {
    return fail(e);
  }
}

export async function dropDatabasesAction(input: { names: string[] }): Promise<ActionResult<{ sql: string[] }>> {
  const parsed = z.object({ names: z.array(z.string().min(1).max(64)).min(1).max(100) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  try {
    const existing = new Set(await listDatabases());
    for (const n of parsed.data.names) {
      if (SYSTEM_SCHEMAS.has(n.toLowerCase())) return { ok: false, error: `"${n}" is a system schema and can't be dropped here` };
      if (!existing.has(n)) return { ok: false, error: `Database "${n}" no longer exists. Refresh the page.` };
    }
    const sql = parsed.data.names.map((n) => `DROP DATABASE ${quoteId(n)}`);
    await execDdl(null, sql);
    revalidatePath('/', 'layout');
    return { ok: true, data: { sql } };
  } catch (e) {
    return fail(e);
  }
}

export async function alterDatabaseCollationAction(input: { database: string; collation: string }): Promise<ActionResult<{ sql: string }>> {
  const parsed = z.object({ database: z.string().min(1).max(64), collation }).safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  try {
    if (!(await listDatabases()).includes(parsed.data.database)) return { ok: false, error: 'Database not found' };
    await assertCollation(parsed.data.collation);
    const sql = `ALTER DATABASE ${quoteId(parsed.data.database)} COLLATE ${parsed.data.collation}`;
    await execDdl(null, [sql]);
    revalidatePath('/', 'layout');
    return { ok: true, data: { sql } };
  } catch (e) {
    return fail(e);
  }
}

export async function killProcessAction(input: { id: string }): Promise<ActionResult<{ sql: string }>> {
  const parsed = z.object({ id: z.string().regex(/^\d{1,20}$/) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid process id' };
  const sql = `KILL ${parsed.data.id}`;
  try {
    await withConnection(null, async (c) => {
      const [[own]] = await c.query<RowDataPacket[]>('SELECT CONNECTION_ID() AS id');
      if (String(own.id) === parsed.data.id) throw new DdlError("That's this page's own connection");
      await c.query(sql);
    });
    revalidatePath('/server/status');
    return { ok: true, data: { sql } };
  } catch (e) {
    const err = e as { errno?: number; sqlMessage?: string };
    if (err.sqlMessage) return { ok: false, error: `#${err.errno} - ${err.sqlMessage}` };
    return fail(e);
  }
}

/** Tables for the navigation tree (lazy-loaded when a database is expanded). */
export async function navTablesAction(database: string): Promise<ActionResult<Pick<TableSummary, 'name' | 'kind'>[]>> {
  try {
    if (!(await listDatabases()).includes(database)) return { ok: false, error: 'Database not found', code: 'NOT_FOUND' };
    const tables = await listTables(database);
    return { ok: true, data: tables.map(({ name, kind }) => ({ name, kind })) };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Rename / copy database ---------- */

type TransferResult =
  | { ok: true; dryRun: true; steps: string[]; warnings: string[] }
  | { ok: true; dryRun: false; executed: string[]; warnings: string[]; elapsedMs: number }
  | { ok: false; error: string; log?: string };

function transferFail(e: unknown): TransferResult {
  if (e instanceof DdlError) return { ok: false, error: e.message, log: e.sql };
  if ((e as Error)?.name === 'UnauthenticatedError') return { ok: false, error: 'Session expired' };
  const err = e as { errno?: number; sqlMessage?: string; message?: string };
  return { ok: false, error: err.sqlMessage ? `#${err.errno} - ${err.sqlMessage}` : (err.message ?? 'Request failed') };
}

function shape(res: Plan | RunResult, dryRun: boolean): TransferResult {
  if (dryRun) {
    const p = res as Plan;
    return { ok: true, dryRun: true, steps: p.steps.filter((s) => s.kind !== 'session').map((s) => s.sql), warnings: p.warnings };
  }
  const r = res as RunResult;
  return { ok: true, dryRun: false, executed: r.executed, warnings: r.warnings, elapsedMs: r.elapsedMs };
}

async function checkSource(database: string) {
  if (!(await listDatabases()).includes(database)) throw new DdlError(`Database "${database}" not found`);
  if (SYSTEM_SCHEMAS.has(database.toLowerCase())) throw new DdlError("System schemas can't be renamed or copied here");
}

export async function renameDatabaseAction(input: {
  database: string;
  to: string;
  adjustPrivileges: boolean;
  dryRun: boolean;
}): Promise<TransferResult> {
  const parsed = z
    .object({ database: z.string().min(1).max(64), to: dbName, adjustPrivileges: z.boolean(), dryRun: z.boolean() })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const { database, to, adjustPrivileges, dryRun } = parsed.data;
  try {
    await checkSource(database);
    if (SYSTEM_SCHEMAS.has(to.toLowerCase())) return { ok: false, error: `"${to}" is a reserved schema name` };
    const res = await renameDatabase(database, to, adjustPrivileges, dryRun);
    if (!dryRun) revalidatePath('/', 'layout');
    return shape(res, dryRun);
  } catch (e) {
    if (!dryRun) revalidatePath('/', 'layout');
    return transferFail(e);
  }
}

export async function copyDatabaseAction(input: {
  database: string;
  to: string;
  mode: CopyMode;
  createDatabase: boolean;
  dropExisting: boolean;
  keepAutoIncrement: boolean;
  adjustPrivileges: boolean;
  dryRun: boolean;
}): Promise<TransferResult> {
  const parsed = z
    .object({
      database: z.string().min(1).max(64),
      to: dbName,
      mode: z.enum(['structure', 'data', 'both']),
      createDatabase: z.boolean(),
      dropExisting: z.boolean(),
      keepAutoIncrement: z.boolean(),
      adjustPrivileges: z.boolean(),
      dryRun: z.boolean(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const { database, to, dryRun, ...opts } = parsed.data;
  try {
    await checkSource(database);
    if (to === database) return { ok: false, error: 'Choose a different target database' };
    if (SYSTEM_SCHEMAS.has(to.toLowerCase())) return { ok: false, error: `"${to}" is a reserved schema name` };
    const res = await copyDatabase(database, to, opts, dryRun);
    if (!dryRun) revalidatePath('/', 'layout');
    return shape(res, dryRun);
  } catch (e) {
    if (!dryRun) revalidatePath('/', 'layout');
    return transferFail(e);
  }
}
