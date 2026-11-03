import 'server-only';
import mysql, { type Pool } from 'mysql2/promise';
import type { ConnectionConfig } from './types';

type Entry = { pool: Pool; lastUsed: number };
const IDLE_MS = 10 * 60 * 1000;
const MAX_POOLS = 50;

const g = globalThis as typeof globalThis & {
  __dbxPools?: Map<string, Entry>;
  __dbxSweep?: ReturnType<typeof setInterval>;
};
const pools = (g.__dbxPools ??= new Map<string, Entry>());

if (!g.__dbxSweep) {
  g.__dbxSweep = setInterval(() => {
    const now = Date.now();
    for (const [id, e] of pools) if (now - e.lastUsed > IDLE_MS) void closePool(id);
  }, 60_000);
  g.__dbxSweep.unref?.();
}

export const baseOptions = (cfg: ConnectionConfig): mysql.ConnectionOptions => ({
  host: cfg.host,
  port: cfg.port,
  user: cfg.user,
  password: cfg.password,
  ssl: cfg.ssl ? { rejectUnauthorized: true } : undefined,
  charset: 'utf8mb4',
  connectTimeout: 10_000,
  multipleStatements: false, // the Query Runner splits statements itself
  dateStrings: true, // never let JS Date mangle DATETIME/zero dates
  supportBigNumbers: true,
  bigNumberStrings: true, // BIGINT/DECIMAL as strings, no precision loss
  jsonStrings: true, // JSON as the exact stored text (MySQL JSON type and MariaDB's LONGTEXT JSON alike)
});

export function getPool(id: string, cfg: ConnectionConfig): Pool {
  const hit = pools.get(id);
  if (hit) {
    hit.lastUsed = Date.now();
    pools.delete(id);
    pools.set(id, hit); // move to MRU end
    return hit.pool;
  }
  if (pools.size >= MAX_POOLS) {
    const lru = pools.keys().next().value;
    if (lru) void closePool(lru);
  }
  const pool = mysql.createPool({
    ...baseOptions(cfg),
    connectionLimit: 5,
    maxIdle: 2,
    idleTimeout: 60_000,
    enableKeepAlive: true,
  });
  pools.set(id, { pool, lastUsed: Date.now() });
  return pool;
}

export async function closePool(id: string): Promise<void> {
  const e = pools.get(id);
  if (!e) return;
  pools.delete(id);
  await e.pool.end().catch(() => {});
}
