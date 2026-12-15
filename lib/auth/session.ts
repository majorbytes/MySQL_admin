import 'server-only';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { ConnectionConfigSchema, type ConnectionConfig, type SessionEntry, type SessionInfo, type SessionPayload } from '@/lib/db/types';

export const SESSION_COOKIE = 'dbx_session';
const TTL_MS = 8 * 60 * 60 * 1000;
/** Servers you can be signed in to at once (keeps the cookie well under 4 KB). */
export const MAX_SESSIONS = 6;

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

function entry(raw: unknown): SessionEntry | null {
  const r = raw as { cfg?: unknown; exp?: unknown };
  const cfg = ConnectionConfigSchema.safeParse(r?.cfg);
  if (!cfg.success || typeof r.exp !== 'number' || r.exp < Date.now()) return null;
  return { cfg: cfg.data, exp: r.exp };
}

function unseal(token: string): SessionPayload | null {
  try {
    const buf = Buffer.from(token, 'base64url');
    const d = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    const json = JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
    if (json?.v === 1) {
      const e = entry(json);
      return e ? { v: 2, list: [e], active: 0 } : null;
    }
    if (json?.v !== 2 || !Array.isArray(json.list)) return null;
    // Drop expired servers, keeping the active one active if it survives
    const kept: SessionEntry[] = [];
    let active = -1;
    json.list.slice(0, MAX_SESSIONS).forEach((raw: unknown, i: number) => {
      const e = entry(raw);
      if (!e) return;
      if (i === json.active) active = kept.length;
      kept.push(e);
    });
    if (!kept.length) return null;
    return { v: 2, list: kept, active: active < 0 ? -1 : active };
  } catch {
    return null; // tampered, wrong key, or malformed
  }
}

async function read(): Promise<SessionPayload | null> {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  return raw ? unseal(raw) : null;
}

/** Whether the session cookie is HTTPS-only (production, unless INSECURE_COOKIES=true). */
export const secureCookies = () => process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== 'true';

async function write(p: SessionPayload | null): Promise<void> {
  const jar = await cookies();
  if (!p || !p.list.length) {
    jar.delete(SESSION_COOKIE);
    return;
  }
  const exp = Math.max(...p.list.map((e) => e.exp));
  jar.set(SESSION_COOKIE, seal(p), {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: 'strict',
    path: '/',
    maxAge: Math.max(1, Math.round((exp - Date.now()) / 1000)),
  });
}

const sameServer = (a: ConnectionConfig, b: ConnectionConfig) =>
  a.host.toLowerCase() === b.host.toLowerCase() && a.port === b.port && a.user === b.user;

/** Short id of a signed-in server for the UI (no password involved). */
export const sessionId = (cfg: ConnectionConfig) =>
  createHash('sha256').update(`${cfg.user}\0${cfg.host.toLowerCase()}\0${cfg.port}`).digest('base64url').slice(0, 12);

/** Signs in to a server: replaces the entry for the same host, port and user, and makes it active. */
export async function setSession(cfg: ConnectionConfig): Promise<{ dropped: ConnectionConfig | null }> {
  const cur = await read();
  const list = (cur?.list ?? []).filter((e) => !sameServer(e.cfg, cfg));
  list.unshift({ cfg, exp: Date.now() + TTL_MS });
  // Over the limit: sign out of the least recently added server
  const dropped = list.length > MAX_SESSIONS ? list.pop()!.cfg : null;
  await write({ v: 2, list, active: 0 });
  return { dropped };
}

/** The active server's connection settings. */
export async function getSession(): Promise<ConnectionConfig | null> {
  const p = await read();
  return p && p.active >= 0 ? p.list[p.active]?.cfg ?? null : null;
}

export async function listSessions(): Promise<SessionInfo[]> {
  const p = await read();
  return (p?.list ?? []).map((e, i) => ({
    id: sessionId(e.cfg), host: e.cfg.host, port: e.cfg.port, user: e.cfg.user, ssl: e.cfg.ssl, active: i === p!.active,
  }));
}

/** Makes another signed-in server active. False if it isn't signed in (any more). */
export async function switchSession(id: string): Promise<boolean> {
  const p = await read();
  const i = p?.list.findIndex((e) => sessionId(e.cfg) === id) ?? -1;
  if (!p || i < 0) return false;
  await write({ ...p, active: i });
  return true;
}

/** Signs out of the active server; another signed-in server (if any) becomes active. Returns what was removed. */
export async function clearSession(): Promise<{ removed: ConnectionConfig | null; remaining: number }> {
  const p = await read();
  if (!p || p.active < 0) {
    if (p) await write({ ...p, active: 0 });
    return { removed: null, remaining: p?.list.length ?? 0 };
  }
  const removed = p.list[p.active].cfg;
  const list = p.list.filter((_, i) => i !== p.active);
  await write(list.length ? { v: 2, list, active: 0 } : null);
  return { removed, remaining: list.length };
}

/** Signs out of every server. */
export async function clearAllSessions(): Promise<ConnectionConfig[]> {
  const p = await read();
  await write(null);
  return p?.list.map((e) => e.cfg) ?? [];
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
