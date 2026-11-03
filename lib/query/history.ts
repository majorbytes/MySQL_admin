// Per-browser query history and editor drafts. localStorage can be unavailable
// (private mode, quota, sandboxed iframes), so every access is guarded.

export interface HistoryEntry {
  sql: string;
  at: number;
}

const MAX_ENTRIES = 30;
const historyKey = (database: string) => `dbx:history:${database}`;
const draftKey = (key: string) => `dbx:draft:${key}`;

export function loadHistory(database: string): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(historyKey(database));
    const parsed = raw ? (JSON.parse(raw) as HistoryEntry[]) : [];
    return Array.isArray(parsed) ? parsed.filter((e) => typeof e?.sql === 'string') : [];
  } catch {
    return [];
  }
}

export function pushHistory(database: string, sql: string): HistoryEntry[] {
  const entry = { sql: sql.trim(), at: Date.now() };
  const next = [entry, ...loadHistory(database).filter((e) => e.sql !== entry.sql)].slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(historyKey(database), JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

export function loadDraft(key: string): string | null {
  try {
    return localStorage.getItem(draftKey(key));
  } catch {
    return null;
  }
}

export function saveDraft(key: string, sql: string): void {
  try {
    localStorage.setItem(draftKey(key), sql);
  } catch {
    /* ignore */
  }
}
