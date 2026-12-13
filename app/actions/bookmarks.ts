'use server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ActionResult } from '@/lib/db/types';
import { getSession } from '@/lib/auth/session';
import { readStore, updateStore, type Bookmark } from '@/lib/store/app-store';

const MAX_PER_SERVER = 2000;

export type BookmarkView = Bookmark & { mine: boolean };

const dbSchema = z.string().min(1).max(64).nullable();

/** Bookmarks for a page: this database's and server-level ones, yours and shared ones. */
export async function listBookmarksAction(database: string | null): Promise<ActionResult<BookmarkView[]>> {
  const cfg = await getSession();
  if (!cfg) return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  const db = dbSchema.safeParse(database);
  if (!db.success) return { ok: false, error: 'Invalid database' };
  try {
    const list = await readStore(cfg, (s) => s.bookmarks);
    return {
      ok: true,
      data: list
        .filter((b) => (b.owner === cfg.user || b.shared) && (b.database === db.data || b.database === null))
        .sort((a, b) => a.label.localeCompare(b.label))
        .map((b) => ({ ...b, mine: b.owner === cfg.user })),
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const AddSchema = z.object({
  label: z.string().trim().min(1, 'Give the bookmark a label').max(200),
  sql: z.string().trim().min(1, 'The editor is empty').max(1_000_000),
  database: dbSchema,
  shared: z.boolean(),
  /** Replace your existing bookmark with the same label (in the same database). */
  replace: z.boolean(),
});

export async function addBookmarkAction(input: z.input<typeof AddSchema>): Promise<ActionResult<{ id: string; replaced: boolean }>> {
  const cfg = await getSession();
  if (!cfg) return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  const parsed = AddSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid bookmark' };
  const d = parsed.data;
  try {
    return await updateStore(cfg, (s) => {
      const same = s.bookmarks.findIndex((b) => b.owner === cfg.user && b.database === d.database && b.label.toLowerCase() === d.label.toLowerCase());
      if (same >= 0 && !d.replace) return { ok: false as const, error: `You already have a bookmark called "${d.label}". Tick "Replace" to overwrite it.` };
      if (same < 0 && s.bookmarks.length >= MAX_PER_SERVER) return { ok: false as const, error: 'Too many bookmarks on this server (2,000). Delete some first.' };
      const b: Bookmark = { id: randomUUID(), owner: cfg.user, label: d.label, sql: d.sql, database: d.database, shared: d.shared, createdAt: new Date().toISOString() };
      if (same >= 0) s.bookmarks[same] = b;
      else s.bookmarks.push(b);
      return { ok: true as const, data: { id: b.id, replaced: same >= 0 } };
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function deleteBookmarkAction(id: string): Promise<ActionResult<null>> {
  const cfg = await getSession();
  if (!cfg) return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  try {
    return await updateStore(cfg, (s) => {
      const i = s.bookmarks.findIndex((b) => b.id === id);
      if (i < 0) return { ok: false as const, error: 'This bookmark no longer exists.' };
      if (s.bookmarks[i].owner !== cfg.user) return { ok: false as const, error: 'Only the account that created a bookmark can delete it.' };
      s.bookmarks.splice(i, 1);
      return { ok: true as const, data: null };
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
