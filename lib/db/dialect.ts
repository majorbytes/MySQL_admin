import 'server-only';
import type { RowDataPacket } from 'mysql2/promise';
import { getSession, poolId, UnauthenticatedError } from '@/lib/auth/session';
import { withConnection } from './connection';

export type Dialect = 'mysql' | 'mariadb';

const g = globalThis as typeof globalThis & { __dbxDialect?: Map<string, Dialect> };
const cache = (g.__dbxDialect ??= new Map());

export async function getDialect(): Promise<Dialect> {
  const cfg = await getSession();
  if (!cfg) throw new UnauthenticatedError();
  const id = poolId(cfg);
  const hit = cache.get(id);
  if (hit) return hit;
  const version = await withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>('SELECT VERSION() AS v');
    return String(rows[0]?.v ?? '');
  });
  const d: Dialect = /mariadb/i.test(version) ? 'mariadb' : 'mysql';
  cache.set(id, d);
  return d;
}

/** Server-side statement timeout for a SELECT. `ms` is app-controlled (never user input). */
export function withStatementTimeout(dialect: Dialect, selectSql: string, ms: number): string {
  const safeMs = Math.max(1, Math.floor(ms));
  return dialect === 'mariadb'
    ? `SET STATEMENT max_statement_time=${safeMs / 1000} FOR ${selectSql}`
    : selectSql.replace(/^\s*SELECT\b/i, (m) => `${m} /*+ MAX_EXECUTION_TIME(${safeMs}) */`);
}

export const TIMEOUT_ERRNOS = new Set([3024 /* MySQL */, 1969 /* MariaDB */]);
