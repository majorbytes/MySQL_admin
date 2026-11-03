'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/lib/db/types';
import { listDatabases } from '@/lib/db/connection';
import { DdlError, execDdl } from '@/lib/db/exec-ddl';
import { getTableStructure, listTables } from '@/lib/explorer/metadata';
import { listCollations, listEngines } from '@/lib/server/info';
import { quoteId, quoteString } from '@/lib/schema/ddl';
import { CreateTableSchema, createTableSql, type CreateTableInput } from '@/lib/schema/create-table';
import type { TableSummary } from '@/lib/explorer/types';

/*
 * phpMyAdmin's table operations (Empty, Drop, Rename/Move, Copy, Maintenance, Table options,
 * Create table). As with ALTER, the client never sends raw DDL: it sends names/options, the
 * server validates them against the live schema and builds the statements itself.
 */

const identifier = z
  .string()
  .min(1, 'Required')
  .max(64, 'Max 64 characters')
  .refine((s) => s.trim() === s, 'No leading/trailing spaces');
const collation = z.string().regex(/^[a-z0-9_]+$/i).max(64);
const engine = z.string().regex(/^[a-z0-9_]+$/i).max(64);

type Result = ActionResult<{ sql: string[]; elapsedMs: number; rows: Record<string, string>[] }>;

function fail(err: unknown): { ok: false; error: string; code?: string } {
  if (err instanceof DdlError) return { ok: false, error: err.message, code: err.code };
  if ((err as Error)?.name === 'UnauthenticatedError') return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  return { ok: false, error: (err as Error)?.message ?? 'Request failed' };
}

// Navigation tree + every page under the layout depend on the schema
const revalidate = () => revalidatePath('/', 'layout');

async function requireDatabase(database: string) {
  if (!(await listDatabases()).includes(database)) throw new DdlError(`Database "${database}" not found`);
}

/** Resolves names against the live table list; throws on a stale name. */
async function requireTables(database: string, names: string[]): Promise<TableSummary[]> {
  await requireDatabase(database);
  const all = new Map((await listTables(database)).map((t) => [t.name, t]));
  return names.map((n) => {
    const t = all.get(n);
    if (!t) throw new DdlError(`Table "${n}" no longer exists. Refresh the page.`);
    return t;
  });
}

const withFkChecks = (statements: string[], disable: boolean) =>
  disable ? ['SET FOREIGN_KEY_CHECKS = 0', ...statements, 'SET FOREIGN_KEY_CHECKS = 1'] : statements;

const BulkSchema = z.object({
  database: identifier,
  tables: z.array(identifier).min(1).max(1000),
  disableForeignKeyChecks: z.boolean().default(false),
});

export async function emptyTablesAction(input: z.input<typeof BulkSchema>): Promise<Result> {
  const parsed = BulkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  const { database, tables, disableForeignKeyChecks } = parsed.data;
  try {
    const found = await requireTables(database, tables);
    const views = found.filter((t) => t.kind !== 'table');
    if (views.length) return { ok: false, error: `"${views[0].name}" is a view and can't be emptied` };
    const res = await execDdl(database, withFkChecks(found.map((t) => `TRUNCATE TABLE ${quoteId(t.name)}`), disableForeignKeyChecks));
    revalidate();
    return { ok: true, data: res };
  } catch (e) {
    return fail(e);
  }
}

export async function dropTablesAction(input: z.input<typeof BulkSchema>): Promise<Result> {
  const parsed = BulkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  const { database, tables, disableForeignKeyChecks } = parsed.data;
  try {
    const found = await requireTables(database, tables);
    const stmts = found.map((t) => `${t.kind === 'table' ? 'DROP TABLE' : 'DROP VIEW'} ${quoteId(t.name)}`);
    const res = await execDdl(database, withFkChecks(stmts, disableForeignKeyChecks));
    revalidate();
    return { ok: true, data: res };
  } catch (e) {
    return fail(e);
  }
}

const MAINTENANCE = ['CHECK', 'ANALYZE', 'OPTIMIZE', 'REPAIR', 'CHECKSUM'] as const;

export async function tableMaintenanceAction(input: { database: string; tables: string[]; op: (typeof MAINTENANCE)[number] }): Promise<Result> {
  const parsed = z.object({ database: identifier, tables: z.array(identifier).min(1).max(1000), op: z.enum(MAINTENANCE) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  const { database, tables, op } = parsed.data;
  try {
    const found = await requireTables(database, tables);
    const list = found.filter((t) => t.kind === 'table').map((t) => quoteId(t.name)).join(', ');
    if (!list) return { ok: false, error: 'Views have no maintenance operations' };
    const res = await execDdl(database, [`${op} TABLE ${list}`]);
    revalidate();
    return { ok: true, data: res };
  } catch (e) {
    return fail(e);
  }
}

export async function renameTableAction(input: { database: string; table: string; to: string; toDatabase?: string }): Promise<Result> {
  const parsed = z.object({ database: identifier, table: identifier, to: identifier, toDatabase: identifier.optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const { database, table, to } = parsed.data;
  const toDb = parsed.data.toDatabase ?? database;
  try {
    await requireTables(database, [table]);
    await requireDatabase(toDb);
    if ((await listTables(toDb)).some((t) => t.name === to)) return { ok: false, error: `Table "${toDb}.${to}" already exists` };
    const target = toDb === database ? quoteId(to) : `${quoteId(toDb)}.${quoteId(to)}`;
    const res = await execDdl(database, [`RENAME TABLE ${quoteId(table)} TO ${target}`]);
    revalidate();
    return { ok: true, data: res };
  } catch (e) {
    return fail(e);
  }
}

export async function copyTableAction(input: {
  database: string;
  table: string;
  to: string;
  toDatabase: string;
  mode: 'structure' | 'data' | 'both';
}): Promise<Result> {
  const parsed = z
    .object({ database: identifier, table: identifier, to: identifier, toDatabase: identifier, mode: z.enum(['structure', 'data', 'both']) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const { database, table, to, toDatabase, mode } = parsed.data;
  try {
    const [src] = await requireTables(database, [table]);
    if (src.kind !== 'table') return { ok: false, error: 'Views cannot be copied here' };
    await requireDatabase(toDatabase);
    const exists = (await listTables(toDatabase)).some((t) => t.name === to);
    if (mode !== 'data' && exists) return { ok: false, error: `Table "${toDatabase}.${to}" already exists` };
    if (mode === 'data' && !exists) return { ok: false, error: `Table "${toDatabase}.${to}" doesn't exist (choose "Structure and data")` };
    const structure = await getTableStructure(database, table);
    if (!structure) return { ok: false, error: 'Table not found' };
    const source = `${quoteId(database)}.${quoteId(table)}`;
    const target = `${quoteId(toDatabase)}.${quoteId(to)}`;
    // Generated columns can't be inserted into: copy only the stored ones
    const cols = structure.columns.filter((c) => !c.generationExpression).map((c) => quoteId(c.name)).join(', ');
    const stmts: string[] = [];
    if (mode !== 'data') stmts.push(`CREATE TABLE ${target} LIKE ${source}`);
    if (mode !== 'structure') stmts.push(`INSERT INTO ${target} (${cols}) SELECT ${cols} FROM ${source}`);
    const res = await execDdl(null, stmts);
    revalidate();
    return { ok: true, data: res };
  } catch (e) {
    return fail(e);
  }
}

export async function tableOptionsAction(input: {
  database: string;
  table: string;
  comment?: string;
  engine?: string;
  collation?: string;
  autoIncrement?: string;
}): Promise<Result> {
  const parsed = z
    .object({
      database: identifier,
      table: identifier,
      comment: z.string().max(2048).optional(),
      engine: engine.optional(),
      collation: collation.optional(),
      autoIncrement: z.string().regex(/^\d{1,20}$/, 'AUTO_INCREMENT must be a whole number').optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const o = parsed.data;
  try {
    const [t] = await requireTables(o.database, [o.table]);
    if (t.kind !== 'table') return { ok: false, error: 'Views have no table options' };
    const clauses: string[] = [];
    if (o.comment !== undefined && o.comment !== t.comment) clauses.push(`COMMENT = ${quoteString(o.comment)}`);
    if (o.engine && o.engine !== t.engine) {
      if (!(await listEngines()).includes(o.engine)) return { ok: false, error: `Engine ${o.engine} is not available` };
      clauses.push(`ENGINE = ${o.engine}`);
    }
    if (o.collation && o.collation !== t.collation) {
      if (!(await listCollations()).some((c) => c.collation === o.collation)) return { ok: false, error: 'Unknown collation' };
      clauses.push(`DEFAULT COLLATE = ${o.collation}`);
    }
    if (o.autoIncrement && o.autoIncrement !== t.autoIncrement) clauses.push(`AUTO_INCREMENT = ${o.autoIncrement}`);
    if (!clauses.length) return { ok: false, error: 'Nothing changed' };
    const res = await execDdl(o.database, [`ALTER TABLE ${quoteId(t.name)} ${clauses.join(', ')}`]);
    revalidate();
    return { ok: true, data: res };
  } catch (e) {
    return fail(e);
  }
}

export async function createTableAction(input: CreateTableInput): Promise<Result> {
  const parsed = CreateTableSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path[0] === 'columns' && typeof issue.path[1] === 'number' ? `Column ${issue.path[1] + 1}: ` : '';
    return { ok: false, error: where + (issue?.message ?? 'Invalid input') };
  }
  const d = parsed.data;
  try {
    await requireDatabase(d.database);
    if ((await listTables(d.database)).some((t) => t.name.toLowerCase() === d.name.toLowerCase())) {
      return { ok: false, error: `Table "${d.name}" already exists` };
    }
    if (d.engine && !(await listEngines()).includes(d.engine)) return { ok: false, error: `Engine ${d.engine} is not available` };
    if (d.collation && !(await listCollations()).some((c) => c.collation === d.collation)) return { ok: false, error: 'Unknown collation' };
    const res = await execDdl(d.database, [createTableSql(d)]);
    revalidate();
    return { ok: true, data: res };
  } catch (e) {
    return fail(e);
  }
}
