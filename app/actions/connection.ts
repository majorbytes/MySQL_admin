'use server';
import mysql from 'mysql2/promise';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { z } from 'zod';
import { ConnectionConfigSchema, type ActionResult } from '@/lib/db/types';
import { setSession, clearSession, clearAllSessions, poolId, switchSession, secureCookies } from '@/lib/auth/session';
import { baseOptions, closePool } from '@/lib/db/pool-registry';
import { assertHostAllowed } from '@/lib/db/host-policy';
import { listDatabases } from '@/lib/db/connection';
import { existsSync } from 'node:fs';
import { rateLimit } from '@/lib/rate-limit';

// Inside a Docker container "localhost" is the container itself, not the machine running Docker
const IN_DOCKER = process.env.RUNNING_IN_CONTAINER === '1' || existsSync('/.dockerenv') || existsSync('/run/.containerenv');
const LOOPBACK = /^(localhost|127(\.\d+){3}|::1|\[::1\])$/i;

function mapMysqlError(err: unknown, host?: string): { error: string; code?: string } {
  const code = (err as { code?: string })?.code;
  switch (code) {
    case 'ER_ACCESS_DENIED_ERROR':
      return {
        error:
          IN_DOCKER && host === 'host.docker.internal'
            ? "Access denied. Check the username and password; the connection comes from Docker's network (172.x), so the account must allow that host, e.g. 'user'@'172.%'."
            : 'Access denied: check username/password.',
        code,
      };
    case 'ER_HOST_NOT_PRIVILEGED':
      return { error: 'This MySQL server does not accept connections from the Squeal Admin host. Allow the account from that host (Docker: 172.x).', code };
    case 'ECONNREFUSED':
      if (IN_DOCKER && host && LOOPBACK.test(host)) {
        return {
          error:
            'Connection refused. Squeal Admin runs in Docker, where "localhost" is the container itself. For a MySQL server on this machine, run the app with host networking (see "MySQL on the same machine" in the README) or use host.docker.internal.',
          code,
        };
      }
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
  const h = await headers();
  // Browsers drop HTTPS-only cookies on plain-http pages (except localhost): say so instead of looping
  const origin = h.get('origin') ?? '';
  if (secureCookies() && /^http:\/\//i.test(origin) && !/^http:\/\/(localhost|127(\.\d+){3}|\[::1\])(:\d+)?$/i.test(origin) && h.get('x-forwarded-proto') !== 'https') {
    return {
      ok: false,
      code: 'INSECURE_ORIGIN',
      error:
        'This page is open over plain http://, but the sign-in cookie is HTTPS-only, so you would be signed out at the next click. Open the app over https://, or have the administrator set INSECURE_COOKIES=true in .env and restart the app.',
    };
  }
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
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
    return { ok: false, ...mapMysqlError(err, cfg.host) };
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
