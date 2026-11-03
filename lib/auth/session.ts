import 'server-only';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { ConnectionConfigSchema, type ConnectionConfig, type SessionPayload } from '@/lib/db/types';

export const SESSION_COOKIE = 'dbx_session';
const TTL_MS = 8 * 60 * 60 * 1000;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set (>= 32 chars)');
  return s;
}
const key = () => createHash('sha256').update(secret()).digest();

function seal(payload: SessionPayload): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(payload), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url');
}

function unseal(token: string): SessionPayload | null {
  try {
    const buf = Buffer.from(token, 'base64url');
    const d = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    const json = JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
    const cfg = ConnectionConfigSchema.safeParse(json?.cfg);
    if (json?.v !== 1 || !cfg.success || typeof json.exp !== 'number' || json.exp < Date.now()) return null;
    return { v: 1, cfg: cfg.data, exp: json.exp };
  } catch {
    return null; // tampered, wrong key, or malformed
  }
}

export async function setSession(cfg: ConnectionConfig): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, seal({ v: 1, cfg, exp: Date.now() + TTL_MS }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== 'true',
    sameSite: 'strict',
    path: '/',
    maxAge: TTL_MS / 1000,
  });
}

export async function getSession(): Promise<ConnectionConfig | null> {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  return raw ? unseal(raw)?.cfg ?? null : null;
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Stable, non-reversible pool key. The password never becomes a Map key in plaintext. */
export function poolId(cfg: ConnectionConfig): string {
  return createHmac('sha256', secret())
    .update(`${cfg.user}\0${cfg.password}\0${cfg.host}\0${cfg.port}\0${cfg.ssl}`)
    .digest('hex');
}

export class UnauthenticatedError extends Error {
  constructor() {
    super('Not connected');
    this.name = 'UnauthenticatedError';
  }
}
