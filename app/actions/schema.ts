'use server';
import mysql from 'mysql2/promise';
import type { ResultSetHeader } from 'mysql2';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getSession } from '@/lib/auth/session';
import { baseOptions } from '@/lib/db/pool-registry';
import { getTableStructure } from '@/lib/explorer/metadata';
import { buildAlterSql } from '@/lib/schema/ddl';
import { AlterRequestSchema, type AlterRequest } from '@/lib/schema/types';
import type { ActionResult } from '@/lib/db/types';

const LOCK_WAIT_SECONDS = 10;

function mapDdlError(err: unknown): { error: string; code?: string } {
  const e = err as { code?: string; errno?: number; sqlMessage?: string; message?: string };
  switch (e.errno) {
    case 1205: // ER_LOCK_WAIT_TIMEOUT (metadata lock)
      return {
        error: `Couldn't lock the table within ${LOCK_WAIT_SECONDS}s: another session is using it (an open transaction or long query). Try again when it's idle.`,
        code: e.code,
      };
    case 1845: // ER_ALTER_OPERATION_NOT_SUPPORTED
    case 1846: // ER_ALTER_OPERATION_NOT_SUPPORTED_REASON
      return {
        error: `${(e.sqlMessage ?? '').replace(/\.?\s*$/, '.')} Set Algorithm/Lock to Default to let the server copy the table instead.`,
        code: e.code,
      };
  }
  return { error: e.sqlMessage ? `ERROR ${e.errno}: ${e.sqlMessage}` : (e.message ?? 'ALTER TABLE failed'), code: e.code };
}

export async function alterTableAction(
  input: AlterRequest,
): Promise<ActionResult<{ sql: string; elapsedMs: number; warnings: number }>> {
  const parsed = AlterRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid request', fieldErrors: z.flattenError(parsed.error).fieldErrors };
  }
  const req = parsed.data;

  const cfg = await getSession();
  if (!cfg) return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };

  const structure = await getTableStructure(req.database, req.table).catch(() => null);
  if (!structure) return { ok: false, error: 'Table not found', code: 'NOT_FOUND' };
  if (structure.table.kind !== 'table') return { ok: false, error: 'Views cannot be altered here' };

  // Validate names against the live schema: catches stale UI (someone else changed the table)
  const columns = new Set(structure.columns.map((c) => c.name));
  const indexes = new Set(structure.indexes.map((i) => i.name));
  for (const op of req.ops) {
    if (op.op === 'addColumn') {
      if (columns.has(op.column.name)) return { ok: false, error: `Column "${op.column.name}" already exists` };
      columns.add(op.column.name);
    }
  }
  for (const op of req.ops) {
    const missing = (n: string) => ({ ok: false as const, error: `Column "${n}" no longer exists. Refresh the page.` });
    if (op.op === 'modifyColumn' && !columns.has(op.from)) return missing(op.from);
    if (op.op === 'dropColumn' && !columns.has(op.name)) return missing(op.name);
    if ((op.op === 'addColumn' || op.op === 'modifyColumn') && op.position && op.position !== 'first' && !columns.has(op.position.after)) {
      return missing(op.position.after);
    }
    if (op.op === 'addIndex') {
      for (const c of op.columns) if (!columns.has(c.name)) return missing(c.name);
      if (op.kind === 'PRIMARY' && indexes.has('PRIMARY')) return { ok: false, error: 'Table already has a primary key' };
      if (op.name && indexes.has(op.name)) return { ok: false, error: `Index "${op.name}" already exists` };
      indexes.add(op.kind === 'PRIMARY' ? 'PRIMARY' : op.name);
    }
    if (op.op === 'dropIndex') {
      if (!indexes.has(op.name)) return { ok: false, error: `Index "${op.name}" no longer exists. Refresh the page.` };
      // Lets one ALTER replace an index (edit index, change primary key): DROP x, ADD x
      indexes.delete(op.name);
    }
  }

  const sql = buildAlterSql(structure.table.name, req.ops, { algorithm: req.algorithm, lock: req.lock });

  // Dedicated connection: the session-level lock_wait_timeout must not leak into the pool
  let conn: mysql.Connection | undefined;
  const t0 = performance.now();
  try {
    conn = await mysql.createConnection(baseOptions(cfg));
    // Without this, ALTER waits (default: 1 year) behind any open transaction on the table
    await conn.query(`SET SESSION lock_wait_timeout = ${LOCK_WAIT_SECONDS}`);
    await conn.query('USE ??', [req.database]);
    const [res] = await conn.query<ResultSetHeader>(sql);
    revalidatePath(`/db/${encodeURIComponent(req.database)}`, 'layout');
    return {
      ok: true,
      data: { sql, elapsedMs: Math.round(performance.now() - t0), warnings: res.warningStatus ?? 0 },
    };
  } catch (err) {
    return { ok: false, ...mapDdlError(err) };
  } finally {
    await conn?.end().catch(() => conn?.destroy());
  }
}
