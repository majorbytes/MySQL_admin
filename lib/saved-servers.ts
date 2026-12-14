'use client';
/**
 * Your own saved servers, kept in this browser (localStorage). Never a password: choosing one
 * fills in host, port, user and TLS on the sign-in page.
 */
export interface SavedServer {
  id: string;
  label: string;
  host: string;
  port: number;
  user: string;
  ssl: boolean;
}

const KEY = 'dbx:servers';
const PENDING = 'dbx:pending-server';
const MAX = 50;

export function loadSavedServers(): SavedServer[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v)
      ? v.filter((s) => typeof s?.host === 'string' && typeof s?.user === 'string').map((s) => ({ ...s, port: Number(s.port) || 3306, ssl: !!s.ssl }))
      : [];
  } catch {
    return [];
  }
}

const same = (a: Omit<SavedServer, 'id' | 'label'>, b: Omit<SavedServer, 'id' | 'label'>) =>
  a.host.toLowerCase() === b.host.toLowerCase() && a.port === b.port && a.user === b.user;

export function saveServer(s: Omit<SavedServer, 'id'>): SavedServer[] {
  const list = loadSavedServers();
  const i = list.findIndex((x) => same(x, s));
  const entry: SavedServer = { ...s, id: i >= 0 ? list[i].id : crypto.randomUUID().slice(0, 8) };
  const next = i >= 0 ? list.map((x, j) => (j === i ? entry : x)) : [...list, entry].slice(-MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}

export function removeSavedServer(id: string): SavedServer[] {
  const next = loadSavedServers().filter((s) => s.id !== id);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}

/** "Remember this server" is only kept once the sign-in succeeds (see commitPendingServer). */
export function setPendingServer(s: Omit<SavedServer, 'id'> | null) {
  try {
    if (s) sessionStorage.setItem(PENDING, JSON.stringify(s));
    else sessionStorage.removeItem(PENDING);
  } catch {
    /* ignore */
  }
}

export function commitPendingServer(current: { host: string; port: number; user: string }) {
  try {
    const raw = sessionStorage.getItem(PENDING);
    if (!raw) return;
    sessionStorage.removeItem(PENDING);
    const s = JSON.parse(raw) as Omit<SavedServer, 'id'>;
    if (same(s, { ...current, ssl: false })) saveServer(s);
  } catch {
    /* ignore */
  }
}
