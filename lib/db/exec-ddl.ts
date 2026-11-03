import 'server-only';
import mysql from 'mysql2/promise';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { getSession } from '@/lib/auth/session';
import { baseOptions } from './pool-registry';

const LOCK_WAIT_SECONDS = 10;

export class DdlError extends Error {
  constructor(message: string, public code?: string, public sql?: string) {
    super(message);
  }
}

export interface DdlResult {
  sql: string[];
  elapsedMs: number;
  /** Result rows of the last statement when it returns any (OPTIMIZE / CHECK / ANALYZE / REPAIR). */
  rows: Record<string, string>[];
}

/**
 * Runs app-built DDL (never raw user SQL) on a dedicated connection so the short
 * lock_wait_timeout can't leak into the pool. Stops at the first error.
 */
export async function execDdl(database: string | null, statements: string[]): Promise<DdlResult> {
  const cfg = await getSession();
  if (!cfg) throw new DdlError('Session expired', 'UNAUTHENTICATED');
  let conn: mysql.Connection | undefined;
  const t0 = performance.now();
  let current = '';
  try {
    conn = await mysql.createConnection(baseOptions(cfg));
    // Without this, DDL waits (default: 1 year) behind any open transaction on the table
    await conn.query(`SET SESSION lock_wait_timeout = ${LOCK_WAIT_SECONDS}`);
    if (database) await conn.query('USE ??', [database]);
    let rows: Record<string, string>[] = [];
    for (const sql of statements) {
      current = sql;
      const [res] = await conn.query<ResultSetHeader | RowDataPacket[]>(sql);
      rows = Array.isArray(res)
        ? res.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? '' : String(v)])))
        : [];
    }
    return { sql: statements, elapsedMs: Math.round(performance.now() - t0), rows };
  } catch (err) {
    const e = err as { code?: string; errno?: number; sqlMessage?: string; message?: string };
    if (e.errno === 1205) {
      throw new DdlError(
        `Couldn't lock the table within ${LOCK_WAIT_SECONDS}s: another session is using it. Try again when it's idle.`,
        e.code,
        current,
      );
    }
    throw new DdlError(e.sqlMessage ? `#${e.errno} - ${e.sqlMessage}` : (e.message ?? 'Statement failed'), e.code, current);
  } finally {
    await conn?.end().catch(() => conn?.destroy());
  }
}
