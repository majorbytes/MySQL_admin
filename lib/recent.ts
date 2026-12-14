'use client';
// "Recent" tables list (phpMyAdmin's Recent tab), kept per browser in localStorage.

import { scoped } from './server-scope';

const BASE = 'dbx:recent-tables';
const MAX = 15;
const EVENT = 'dbx:recent-changed';

export interface RecentTable {
  database: string;
  table: string;
}

export function loadRecent(): RecentTable[] {
  try {
    const v = JSON.parse(localStorage.getItem(scoped(BASE)) ?? localStorage.getItem(BASE) ?? '[]' /* before v0.5: not per server */);
    return Array.isArray(v) ? v.filter((r) => typeof r?.database === 'string' && typeof r?.table === 'string') : [];
  } catch {
    return [];
  }
}

export function pushRecent(entry: RecentTable): void {
  try {
    const next = [entry, ...loadRecent().filter((r) => r.database !== entry.database || r.table !== entry.table)].slice(0, MAX);
    localStorage.setItem(scoped(BASE), JSON.stringify(next));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // storage unavailable (private mode / quota): Recent is a convenience only
  }
}

export function onRecentChange(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}
