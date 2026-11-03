import 'server-only';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { getSession, poolId, UnauthenticatedError } from '@/lib/auth/session';
import { getPool } from './pool-registry';
import { SYSTEM_SCHEMAS } from './types';

/**
 * Checks out a pooled connection, binds it to `database` (if given), and always releases it.
 * Server-level callers (database === null) must fully qualify identifiers.
 */
export async function withConnection<T>(
  database: string | null,
  fn: (conn: PoolConnection) => Promise<T>,
): Promise<T> {
  const cfg = await getSession();
  if (!cfg) throw new UnauthenticatedError();
  const conn = await getPool(poolId(cfg), cfg).getConnection();
  try {
    if (database) await conn.query('USE ??', [database]); // ?? = identifier escaping
    return await fn(conn);
  } finally {
    conn.release();
  }
}

export async function listDatabases(opts = { includeSystem: true }): Promise<string[]> {
  return withConnection(null, async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>('SHOW DATABASES');
    // SHOW DATABASES already filters by the user's privileges
    return rows
      .map((r) => String(r.Database))
      .filter((d) => opts.includeSystem || !SYSTEM_SCHEMAS.has(d));
  });
}
