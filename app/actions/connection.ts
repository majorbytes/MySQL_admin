'use server';
import mysql from 'mysql2/promise';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { z } from 'zod';
import { ConnectionConfigSchema, type ActionResult } from '@/lib/db/types';
import { setSession, clearSession, clearAllSessions, poolId, switchSession } from '@/lib/auth/session';
import { baseOptions, closePool } from '@/lib/db/pool-registry';
import { assertHostAllowed } from '@/lib/db/host-policy';
import { listDatabases } from '@/lib/db/connection';
import { rateLimit } from '@/lib/rate-limit';

function mapMysqlError(err: unknown): { error: string; code?: string } {
  const code = (err as { code?: string })?.code;
  switch (code) {
    case 'ER_ACCESS_DENIED_ERROR':
      return { error: 'Access denied: check username/password.', code };
    case 'ECONNREFUSED':
      return { error: 'Connection refused: is MySQL listening on that host/port?', code };
    case 'ETIMEDOUT':
      return { error: 'Connection timed out.', code };
    case 'ENOTFOUND':
      return { error: 'Host not found.', code };
    case 'HANDSHAKE_SSL_ERROR':
      return { error: 'TLS handshake failed.', code };
    case 'HANDSHAKE_NO_SSL_SUPPORT':
      return { error: "The server doesn't support TLS. Untick Require TLS, or enable TLS on the database server.", code };
    default:
      return { error: 'Could not connect to the server.', code };
  }
}

export async function connectAction(
  _prev: ActionResult<{ databases: string[] }> | null,
  formData: FormData,
): Promise<ActionResult<{ databases: string[] }>> {
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (!rateLimit(`connect:${ip}`, 10, 60_000)) {
    return { ok: false, error: 'Too many attempts. Try again in a minute.', code: 'RATE_LIMITED' };
  }

  const parsed = ConnectionConfigSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: 'Invalid input', fieldErrors: z.flattenError(parsed.error).fieldErrors };
  }
  const cfg = parsed.data;

  try {
    assertHostAllowed(cfg.host);
  } catch (e) {
    return { ok: false, error: (e as Error).message, code: 'HOST_NOT_ALLOWED' };
  }

  // Verify with a one-off connection so a bad login never creates a pool
  let probe: mysql.Connection | undefined;
  try {
    probe = await mysql.createConnection(baseOptions(cfg));
    await probe.ping();
  } catch (err) {
    return { ok: false, ...mapMysqlError(err) };
  } finally {
    await probe?.end().catch(() => {});
  }

  const { dropped } = await setSession(cfg);
  if (dropped) await closePool(poolId(dropped)).catch(() => {});
  redirect('/server'); // phpMyAdmin lands on the server home page after login
}

export async function refreshDatabasesAction(): Promise<ActionResult<string[]>> {
  try {
    return { ok: true, data: await listDatabases() };
  } catch (err) {
    if ((err as Error).name === 'UnauthenticatedError') {
      return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
    }
    return { ok: false, ...mapMysqlError(err) };
  }
}

/** Signs out of the current server. If you are signed in to others, the next one becomes current. */
export async function disconnectAction(): Promise<never> {
  const { removed, remaining } = await clearSession();
  if (removed) await closePool(poolId(removed)).catch(() => {});
  redirect(remaining ? '/server' : '/connect');
}

/** Signs out of every server. */
export async function disconnectAllAction(): Promise<never> {
  for (const cfg of await clearAllSessions()) await closePool(poolId(cfg)).catch(() => {});
  redirect('/connect');
}

/** Makes another signed-in server current (no password needed: it is in the session already). */
export async function switchServerAction(id: string): Promise<ActionResult<null>> {
  if (typeof id !== 'string' || id.length > 40) return { ok: false, error: 'Invalid server' };
  return (await switchSession(id)) ? { ok: true, data: null } : { ok: false, error: 'You are no longer signed in to that server. Sign in again.' };
}
