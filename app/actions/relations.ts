'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/lib/db/types';
import { DdlError, execDdl } from '@/lib/db/exec-ddl';
import { getRelations, getRelationTarget } from '@/lib/explorer/relations';
import { ForeignKeySchema, foreignKeyStatements, type RelationTarget } from '@/lib/schema/foreign-keys';

function fail(e: unknown): { ok: false; error: string; code?: string } {
  if ((e as Error)?.name === 'UnauthenticatedError' || (e as DdlError)?.code === 'UNAUTHENTICATED') {
    return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  }
  if (e instanceof DdlError) return { ok: false, error: e.message, code: e.code };
  const err = e as { errno?: number; sqlMessage?: string; message?: string };
  return { ok: false, error: err.sqlMessage ? `#${err.errno} - ${err.sqlMessage}` : (err.message ?? 'Request failed') };
}

/** Columns of a table the user may want to reference (loaded when a target table is picked). */
export async function relationTargetAction(database: string, table: string): Promise<ActionResult<RelationTarget>> {
  try {
    const t = await getRelationTarget(String(database), String(table));
    return t ? { ok: true, data: t } : { ok: false, error: 'Table not found', code: 'NOT_FOUND' };
  } catch (e) {
    return fail(e);
  }
}

const SaveSchema = z.object({
  database: z.string().min(1).max(64),
  table: z.string().min(1).max(64),
  /** Name of an existing constraint to drop (edit or drop). */
  drop: z.string().min(1).max(64).optional(),
  add: ForeignKeySchema.optional(),
});

/**
 * Adds, drops or replaces one foreign key. The client sends the constraint as data; the
 * names are checked against the live schema and the ALTER TABLE is built here.
 */
export async function saveForeignKeyAction(
  input: z.input<typeof SaveSchema>,
  dryRun: boolean,
): Promise<ActionResult<{ sql: string[]; elapsedMs: number }>> {
  const parsed = SaveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const { database, table, drop, add } = parsed.data;
  if (!drop && !add) return { ok: false, error: 'Nothing to change' };
  try {
    const own = await getRelationTarget(database, table);
    if (!own) return { ok: false, error: 'Table not found', code: 'NOT_FOUND' };
    const { outgoing } = await getRelations(database, table);
    if (drop && !outgoing.some((f) => f.name === drop)) {
      return { ok: false, error: `The constraint "${drop}" no longer exists. Refresh the page.` };
    }
    if (add) {
      if (add.name && add.name !== drop && outgoing.some((f) => f.name === add.name)) {
        return { ok: false, error: `A constraint named "${add.name}" already exists on this table.` };
      }
      const ownCols = new Set(own.columns.map((c) => c.name));
      const missing = add.columns.find((c) => !ownCols.has(c));
      if (missing) return { ok: false, error: `Column "${missing}" no longer exists. Refresh the page.` };
      const target = await getRelationTarget(add.refDatabase, add.refTable);
      if (!target) return { ok: false, error: `The table ${add.refDatabase}.${add.refTable} doesn't exist.` };
      const refCols = new Set(target.columns.map((c) => c.name));
      const missingRef = add.refColumns.find((c) => !refCols.has(c));
      if (missingRef) return { ok: false, error: `Column "${missingRef}" doesn't exist in ${add.refTable}.` };
    }
    const sql = foreignKeyStatements(database, table, { drop, add });
    if (dryRun) return { ok: true, data: { sql, elapsedMs: 0 } };
    const r = await execDdl(database, sql);
    revalidatePath(`/db/${encodeURIComponent(database)}`, 'layout');
    return { ok: true, data: { sql: r.sql, elapsedMs: r.elapsedMs } };
  } catch (e) {
    if (e instanceof DdlError && e.sql) {
      const err = fail(e);
      const hint = fkHint(err.error);
      return { ...err, error: `${err.error}${hint ? `\n\n${hint}` : ''}\n\nFailed statement: ${e.sql}` };
    }
    return fail(e);
  }
}

/** Plain-language hints for the server's famously vague foreign key errors. */
function fkHint(message: string): string | null {
  const m = /^#(\d+)/.exec(message);
  switch (Number(m?.[1])) {
    case 1452:
      return 'Some existing rows have values that are not in the referenced table. Fix or delete those rows first (Search for values that have no match), then try again.';
    case 1005:
    case 1215:
    case 1822:
    case 6125:
      return 'Check that both tables use InnoDB, that the columns have exactly the same type, length, signedness and (for text) character set and collation, and that the referenced columns are the primary key or a unique index.';
    case 1830:
      return 'ON DELETE / ON UPDATE SET NULL needs columns that allow NULL. Change the column to allow NULL, or choose another action.';
    case 1828:
    case 1553:
      return 'The index on these columns is still needed by a foreign key. Drop the foreign key first.';
    default:
      return null;
  }
}
