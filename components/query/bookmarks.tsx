'use client';
import { useEffect, useState } from 'react';
import { Popover } from 'radix-ui';
import { Bookmark, Loader2, Play, Trash2, Users } from 'lucide-react';
import { addBookmarkAction, deleteBookmarkAction, listBookmarksAction, type BookmarkView } from '@/app/actions/bookmarks';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { HelpTip } from '@/components/help/help-tip';

/**
 * phpMyAdmin's bookmarks: named queries saved on the Squeal Admin server (not in the browser),
 * optionally shared with every account on this database server.
 */
export function Bookmarks({
  database, sql, disabled, onLoad, onRun,
}: {
  database: string | null;
  sql: string;
  disabled: boolean;
  onLoad: (sql: string) => void;
  onRun: (sql: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<BookmarkView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [shared, setShared] = useState(false);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const reload = async () => {
    const r = await listBookmarksAction(database);
    if (r.ok) {
      setList(r.data);
      setError(null);
    } else setError(r.error);
  };

  useEffect(() => {
    if (!open) return;
    let live = true;
    listBookmarksAction(database).then((r) => {
      if (!live) return;
      if (r.ok) setList(r.data);
      else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [open, database]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const r = await addBookmarkAction({ label, sql, database, shared, replace });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    setNote(r.data.replaced ? `Bookmark "${label}" replaced.` : `Bookmark "${label}" saved.`);
    setLabel('');
    setShared(false);
    setReplace(false);
    await reload();
  }

  async function remove(b: BookmarkView) {
    setBusy(true);
    const r = await deleteBookmarkAction(b.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setNote(`Bookmark "${b.label}" deleted.`);
    await reload();
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="outline" size="sm" className="h-8" disabled={disabled} aria-label="Bookmarks">
          <Bookmark className="mr-1 h-4 w-4" aria-hidden /> Bookmarks
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="z-50 w-[min(34rem,92vw)] space-y-3 rounded-md border bg-popover p-3 text-popover-foreground shadow-lg">
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            Bookmarks{database ? <> in <span className="font-mono">{database}</span></> : ' (server)'}
            <HelpTip label="Bookmarks" href="/help/sql#bookmarks">
              Saved, named queries. They are stored by Squeal Admin, so they follow you to any browser. Shared bookmarks are
              visible to every account that signs in to this database server; only their creator can delete them.
            </HelpTip>
          </div>
          {list === null && !error && <p className="text-xs text-muted-foreground"><Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden />Loading…</p>}
          {list && list.length === 0 && <p className="text-xs text-muted-foreground">No bookmarks yet.</p>}
          {list && list.length > 0 && (
            <ul className="max-h-64 divide-y overflow-y-auto rounded-md border" data-testid="bookmark-list">
              {list.map((b) => (
                <li key={b.id} className="flex items-start gap-2 px-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[13px] font-medium">
                      <span className="truncate">{b.label}</span>
                      {b.shared && <Users className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Shared" />}
                      {!b.mine && <span className="shrink-0 text-[10px] text-muted-foreground">by {b.owner}</span>}
                      {b.database === null && database && <span className="shrink-0 text-[10px] text-muted-foreground">server</span>}
                    </div>
                    <code className="block truncate text-[11px] text-muted-foreground">{b.sql.replace(/\s+/g, ' ')}</code>
                  </div>
                  <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => { onLoad(b.sql); setOpen(false); }} aria-label={`Load ${b.label}`}>Load</Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => { onRun(b.sql); setOpen(false); }} aria-label={`Run ${b.label}`}>
                    <Play className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                  {b.mine && (
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-destructive" onClick={() => remove(b)} disabled={busy} aria-label={`Delete ${b.label}`}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={add} className="space-y-2 border-t pt-3">
            <label htmlFor="bm-label" className="text-[13px] font-medium">Bookmark this SQL query</label>
            <div className="flex gap-2">
              <Input id="bm-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label" className="h-8" maxLength={200} />
              <Button type="submit" size="sm" className="h-8" disabled={busy || !label.trim() || !sql.trim()}>
                {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />}Save
              </Button>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <label className="flex items-center gap-1.5"><Checkbox checked={shared} onCheckedChange={(v) => setShared(v === true)} /> Let every user access this bookmark</label>
              <label className="flex items-center gap-1.5"><Checkbox checked={replace} onCheckedChange={(v) => setReplace(v === true)} /> Replace existing bookmark of same name</label>
            </div>
          </form>
          {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
