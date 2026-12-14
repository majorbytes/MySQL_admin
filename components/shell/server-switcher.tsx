'use client';
import { useEffect, useState, useTransition } from 'react';
import { DropdownMenu } from 'radix-ui';
import { Check, ChevronsUpDown, Loader2, LogOut, Plus, Server, Star } from 'lucide-react';
import { disconnectAction, disconnectAllAction, switchServerAction } from '@/app/actions/connection';
import { loadSavedServers, type SavedServer } from '@/lib/saved-servers';
import type { SessionInfo } from '@/lib/db/types';

export interface PresetInfo {
  id: string;
  label: string;
  host: string;
  port: number;
  ssl: boolean;
}

const hostLabel = (h: { host: string; port: number }) => (h.port === 3306 ? h.host : `${h.host}:${h.port}`);
const item =
  'flex cursor-default items-center gap-2 rounded px-2 py-1.5 text-[13px] outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent';

/** phpMyAdmin's "Current server" choice: switch between signed-in servers, or sign in to another. */
export function ServerSwitcher({ sessions, presets }: { sessions: SessionInfo[]; presets: PresetInfo[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedServer[]>([]);
  const current = sessions.find((s) => s.active);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is client-only
    setSaved(loadSavedServers());
  }, []);

  const signedIn = (h: { host: string; port: number; user?: string }) =>
    sessions.some((s) => s.host.toLowerCase() === h.host.toLowerCase() && s.port === h.port && (!h.user || s.user === h.user));
  const otherSaved = saved.filter((s) => !signedIn(s));
  const otherPresets = presets.filter((p) => !sessions.some((s) => s.host.toLowerCase() === p.host.toLowerCase() && s.port === p.port));

  const switchTo = (id: string) =>
    start(async () => {
      const r = await switchServerAction(id);
      // Full reload: every cached list (databases, tables, rows) belongs to the old server
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload on purpose: cached data belongs to the old server
      if (r.ok) window.location.assign('/server');
      else setError(r.error);
    });

  return (
    <div>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          className="flex w-full items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-left text-[12px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Current server"
          title="Current server: switch or sign in to another"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden /> : <Server className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
          <span className="min-w-0 flex-1 truncate">
            {current ? (
              <>
                <span className="text-muted-foreground">{current.user}@</span>
                {hostLabel(current)}
              </>
            ) : (
              'No server'
            )}
          </span>
          {sessions.length > 1 && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">{sessions.length}</span>}
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={4} className="z-50 max-h-[70dvh] min-w-64 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
            <DropdownMenu.Label className="px-2 pt-1 pb-0.5 text-[11px] font-semibold text-muted-foreground uppercase">Signed in</DropdownMenu.Label>
            {sessions.map((s) => (
              <DropdownMenu.Item key={s.id} className={item} disabled={s.active} onSelect={() => switchTo(s.id)} aria-label={`Switch to ${s.user}@${hostLabel(s)}`}>
                {s.active ? <Check className="h-3.5 w-3.5" aria-hidden /> : <span className="w-3.5" />}
                <span className="truncate">
                  <span className="text-muted-foreground">{s.user}@</span>
                  {hostLabel(s)}
                </span>
                {s.ssl && <span className="ml-auto text-[10px] text-muted-foreground">TLS</span>}
              </DropdownMenu.Item>
            ))}
            {(otherPresets.length > 0 || otherSaved.length > 0) && (
              <>
                <DropdownMenu.Separator className="my-1 h-px bg-border" />
                <DropdownMenu.Label className="px-2 pt-1 pb-0.5 text-[11px] font-semibold text-muted-foreground uppercase">Saved servers</DropdownMenu.Label>
                {otherPresets.map((p) => (
                  <DropdownMenu.Item key={p.id} asChild className={item}>
                    <a href={`/connect?add=1&preset=${p.id}`}>
                      <Server className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                      <span className="truncate">{p.label}</span>
                      <span className="ml-auto truncate pl-2 text-[11px] text-muted-foreground">{hostLabel(p)}</span>
                    </a>
                  </DropdownMenu.Item>
                ))}
                {otherSaved.map((s) => (
                  <DropdownMenu.Item key={s.id} asChild className={item}>
                    <a href={`/connect?add=1&saved=${encodeURIComponent(s.id)}`}>
                      <Star className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                      <span className="truncate">{s.label}</span>
                      <span className="ml-auto truncate pl-2 text-[11px] text-muted-foreground">{s.user}@{hostLabel(s)}</span>
                    </a>
                  </DropdownMenu.Item>
                ))}
              </>
            )}
            <DropdownMenu.Separator className="my-1 h-px bg-border" />
            <DropdownMenu.Item asChild className={item}>
              <a href="/connect?add=1">
                <Plus className="h-3.5 w-3.5" aria-hidden /> Sign in to another server…
              </a>
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => start(() => disconnectAction())}>
              <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out of this server
            </DropdownMenu.Item>
            {sessions.length > 1 && (
              <DropdownMenu.Item className={item} onSelect={() => start(() => disconnectAllAction())}>
                <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out of all servers
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {error && <p role="alert" className="mt-1 text-[11px] text-destructive">{error}</p>}
    </div>
  );
}
