'use server';
import type { RowDataPacket } from 'mysql2/promise';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/db/types';
import { listDatabases, withConnection } from '@/lib/db/connection';
import { DdlError, execDdl } from '@/lib/db/exec-ddl';
import { ViewSchema, viewSql, type ViewDef } from '@/lib/schema/views';

/**
 * Creates a view, or replaces one (CREATE OR REPLACE VIEW is atomic on MySQL and MariaDB).
 * The SELECT is the user's own SQL, run with their privileges like anything in the SQL tab.
 */
export async function saveViewAction(
  input: { database: string; edit?: string; view: ViewDef },
  dryRun: boolean,
): Promise<ActionResult<{ sql: string[]; elapsedMs: number }>> {
  const parsed = ViewSchema.safeParse(input.view);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid view' };
  const v = parsed.data;
  try {
    const database = String(input.database);
    if (!(await listDatabases()).includes(database)) return { ok: false, error: `Database "${database}" not found` };
    const [rows] = await withConnection(null, (c) =>
      c.query<RowDataPacket[]>('SELECT TABLE_TYPE AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [database, v.name]),
    );
    const existing = rows[0] ? String(rows[0].t) : null;
    if (input.edit) {
      if (input.edit !== v.name) return { ok: false, error: 'Rename a view under Operations.' };
      if (!existing) return { ok: false, error: `The view "${v.name}" no longer exists.` };
      v.orReplace = true;
    } else if (existing && !(v.orReplace && existing === 'VIEW')) {
      return {
        ok: false,
        error: existing === 'VIEW' ? `A view named "${v.name}" already exists. Tick OR REPLACE to replace it.` : `A table named "${v.name}" already exists.`,
      };
    }
    const sql = [viewSql(v)];
    if (dryRun) return { ok: true, data: { sql, elapsedMs: 0 } };
    const r = await execDdl(database, sql);
    revalidatePath(`/db/${encodeURIComponent(database)}`, 'layout');
    return { ok: true, data: { sql: r.sql, elapsedMs: r.elapsedMs } };
  } catch (e) {
    if (e instanceof DdlError) return { ok: false, error: e.message };
    const err = e as { errno?: number; sqlMessage?: string; message?: string };
    return { ok: false, error: err.sqlMessage ? `#${err.errno} - ${err.sqlMessage}` : (err.message ?? 'Failed') };
  }
}
