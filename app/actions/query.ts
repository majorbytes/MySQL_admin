'use server';
import { z } from 'zod';
import { getSession, poolId } from '@/lib/auth/session';
import { cancelQuery } from '@/lib/query/registry';
import type { ActionResult } from '@/lib/db/types';

export async function cancelQueryAction(queryId: string): Promise<ActionResult<{ cancelled: boolean }>> {
  if (!z.uuid().safeParse(queryId).success) return { ok: false, error: 'Invalid query id' };
  const cfg = await getSession();
  if (!cfg) return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  // Ownership check: you can only kill queries started by your own credentials
  return { ok: true, data: { cancelled: await cancelQuery(queryId, poolId(cfg)) } };
}
