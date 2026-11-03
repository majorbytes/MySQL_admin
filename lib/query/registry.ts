import 'server-only';
import type { ConnectionConfig } from '@/lib/db/types';
import { getPool } from '@/lib/db/pool-registry';

export interface RunningQuery {
  ownerPoolId: string;
  cfg: ConnectionConfig;
  threadId: number | null;
  cancelled: boolean;
  timedOut: boolean;
  startedAt: number;
}

const g = globalThis as typeof globalThis & { __dbxRunning?: Map<string, RunningQuery> };
const running = (g.__dbxRunning ??= new Map());

export const registerQuery = (id: string, r: RunningQuery) => (running.set(id, r), r);
export const unregisterQuery = (id: string) => void running.delete(id);
export const isRunning = (id: string) => running.has(id);
export const countRunning = (owner: string) =>
  [...running.values()].filter((r) => r.ownerPoolId === owner).length;

/** KILL QUERY needs a *different* connection; use the session's shared pool. */
export async function killQuery(r: RunningQuery): Promise<void> {
  if (r.threadId == null) return;
  try {
    await getPool(r.ownerPoolId, r.cfg).query('KILL QUERY ?', [r.threadId]);
  } catch {
    // statement may already be finished (ER_NO_SUCH_THREAD); nothing to do
  }
}

export async function cancelQuery(id: string, ownerPoolId?: string): Promise<boolean> {
  const r = running.get(id);
  if (!r || (ownerPoolId && r.ownerPoolId !== ownerPoolId)) return false;
  r.cancelled = true;
  await killQuery(r);
  return true;
}
