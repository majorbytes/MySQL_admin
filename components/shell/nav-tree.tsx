'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from 'react';
import { DropdownMenu } from 'radix-ui';
import {
  CircleHelp, Database, Eye, History, Home, Loader2, LogOut, Minus, MinusSquare, Plus, RefreshCw, Search,
  SquareTerminal, Table2, X,
} from 'lucide-react';
import { disconnectAction } from '@/app/actions/connection';
import type { SessionInfo } from '@/lib/db/types';
import { ServerSwitcher, type PresetInfo } from './server-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { useNavTables, useRefreshSchema } from '@/hooks/use-nav-tables';
import { decodeParam } from '@/lib/params';
import { loadRecent, onRecentChange, type RecentTable } from '@/lib/recent';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/brand/logo';

const enc = encodeURIComponent;
const EXPANDED_KEY = 'dbx:nav-expanded';

const iconBtn =
  'inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';

/** phpMyAdmin's navigation panel: logo, quick icons, Recent, and the expandable database tree. */
export function NavTree({ databases, sessions, presets }: { databases: string[]; sessions: SessionInfo[]; presets: PresetInfo[] }) {
  const params = useParams<{ database?: string; table?: string }>();
  const currentDb = params.database ? decodeParam(params.database) : null;
  const currentTable = params.table ? decodeParam(params.table) : null;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const refreshSchema = useRefreshSchema();
  const [leaving, startLeave] = useTransition();

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from localStorage
      if (Array.isArray(saved)) setExpanded(new Set(saved.filter((s) => typeof s === 'string')));
    } catch {
      /* ignore */
    }
  }, []);

  // The database being viewed opens automatically (like phpMyAdmin), but its "−" can still fold it.
  // That choice lasts until you open another database.
  const [currentFolded, setCurrentFolded] = useState(false);
  const [seenDb, setSeenDb] = useState(currentDb);
  if (seenDb !== currentDb) {
    setSeenDb(currentDb);
    setCurrentFolded(false);
  }
  const isOpen = (db: string) => expanded.has(db) || (db === currentDb && !currentFolded);
  const persist = (next: Set<string>) => {
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
    return next;
  };
  const toggle = (db: string) => {
    const open = isOpen(db);
    if (db === currentDb) setCurrentFolded(open);
    setExpanded((s) => {
      const next = new Set(s);
      if (open) next.delete(db);
      else next.add(db);
      return persist(next);
    });
  };

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? databases.filter((d) => d.toLowerCase().includes(q)) : databases;
  }, [databases, filter]);

  const sqlHref = currentDb ? `/db/${enc(currentDb)}/sql` : '/server/sql';

  return (
    <nav aria-label="Databases" className="flex h-full flex-col">
      <div className="space-y-2 border-b px-3 pt-3 pb-2">
        <Link href="/server" className="flex justify-center text-xl leading-none font-bold tracking-tight select-none" aria-label="Squeal Admin: home">
          <Logo iconClassName="h-7 w-7" />
        </Link>
        <div className="flex items-center justify-center gap-0.5">
          <Link href="/server" className={iconBtn} title="Home" aria-label="Home">
            <Home className="h-4 w-4" />
          </Link>
          <button
            type="button"
            className={iconBtn}
            title="Log out of this server"
            aria-label="Log out"
            disabled={leaving}
            onClick={() => startLeave(() => disconnectAction())}
          >
            {leaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
          </button>
          <Link href={sqlHref} className={iconBtn} title="Query window (SQL)" aria-label="SQL query">
            <SquareTerminal className="h-4 w-4" />
          </Link>
          <ThemeToggle className="h-6 w-6" />
          <button type="button" className={iconBtn} title="Reload navigation panel" aria-label="Reload navigation" onClick={refreshSchema}>
            <RefreshCw className="h-4 w-4" />
          </button>
          <a href="/help" target="_blank" rel="noreferrer" className={iconBtn} title="Help center (opens in a new tab)" aria-label="Help center (opens in a new tab)">
            <CircleHelp className="h-4 w-4" />
          </a>
        </div>
        <ServerSwitcher sessions={sessions} presets={presets} />
        <div className="flex items-center gap-1">
          <RecentMenu />
          <button
            type="button"
            className={cn(iconBtn, 'ml-auto')}
            title="Collapse all"
            aria-label="Collapse all"
            onClick={() => {
              setExpanded(persist(new Set()));
              setCurrentFolded(true);
            }}
          >
            <MinusSquare className="h-4 w-4" />
          </button>
        </div>
        {databases.length > 6 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1.5 left-2 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter databases"
              aria-label="Filter databases"
              className="h-7 w-full rounded border bg-background pr-2 pl-7 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto py-1 text-[13px]">
        <ul role="tree" aria-label="Databases">
          <li role="none">
            <Link href="/server/databases" role="treeitem" className="flex items-center gap-1.5 py-0.5 pr-2 pl-3 text-link hover:underline">
              <span className="w-4" />
              <Plus className="h-3.5 w-3.5 text-success" aria-hidden />
              New
            </Link>
          </li>
          {visible.map((db) => (
            <DatabaseNode
              key={db}
              database={db}
              open={isOpen(db)}
              active={db === currentDb}
              activeTable={db === currentDb ? currentTable : null}
              onToggle={() => toggle(db)}
            />
          ))}
          {visible.length === 0 && <li className="px-3 py-2 text-muted-foreground">No databases match.</li>}
        </ul>
      </div>
    </nav>
  );
}

function DatabaseNode({
  database,
  open,
  active,
  activeTable,
  onToggle,
}: {
  database: string;
  open: boolean;
  active: boolean;
  activeTable: string | null;
  onToggle: () => void;
}) {
  const { data: tables, isPending, error } = useNavTables(database, open);
  const base = `/db/${enc(database)}`;
  const Toggle = open ? Minus : Plus;

  return (
    <li role="treeitem" aria-expanded={open} aria-selected={active && !activeTable} className="relative">
      <div className={cn('flex items-center gap-1.5 py-0.5 pr-2 pl-1', active && !activeTable && 'bg-row-hover')}>
        <button
          type="button"
          onClick={onToggle}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${database}`}
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-muted-foreground/50 text-muted-foreground hover:border-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Toggle className="h-3 w-3" />
        </button>
        <Database className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <Link href={base} className={cn('min-w-0 truncate hover:underline', active && 'font-semibold')} title={database}>
          {database}
        </Link>
      </div>
      {open && (
        <ul role="group" className="ml-[13px] border-l border-dotted border-muted-foreground/40">
          <li role="none">
            <Link href={`${base}/create-table`} role="treeitem" className="flex items-center gap-1.5 py-0.5 pr-2 pl-3 text-link hover:underline">
              <Plus className="h-3.5 w-3.5 text-success" aria-hidden /> New
            </Link>
          </li>
          {isPending ? (
            <li className="flex items-center gap-1.5 py-0.5 pl-3 text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…
            </li>
          ) : error ? (
            <li className="py-0.5 pl-3 text-destructive">{error.message}</li>
          ) : (
            tables?.map((t) => {
              const href = `${base}/tables/${enc(t.name)}`;
              const on = t.name === activeTable;
              const Icon = t.kind === 'table' ? Table2 : Eye;
              return (
                <li key={t.name} role="treeitem" aria-selected={on} className={cn('flex items-center gap-1.5 py-0.5 pr-2 pl-3', on && 'bg-row-hover')}>
                  <Link href={`${href}/structure`} title={`Structure of ${t.name}`} aria-label={`Structure of ${t.name}`} className="shrink-0 text-muted-foreground hover:text-foreground">
                    <Icon className="h-3.5 w-3.5" />
                  </Link>
                  <Link href={href} className={cn('min-w-0 truncate hover:underline', on && 'font-semibold')} title={t.name}>
                    {t.name}
                  </Link>
                </li>
              );
            })
          )}
        </ul>
      )}
    </li>
  );
}

const subscribe = (cb: () => void) => onRecentChange(cb);
let cache: { raw: string; value: RecentTable[] } = { raw: '', value: [] };
function snapshot(): RecentTable[] {
  const value = loadRecent();
  const raw = JSON.stringify(value);
  if (raw !== cache.raw) cache = { raw, value };
  return cache.value;
}
const EMPTY: RecentTable[] = [];

function RecentMenu() {
  const recent = useSyncExternalStore(subscribe, snapshot, () => EMPTY);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="inline-flex h-6 items-center gap-1 rounded border bg-background px-2 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <History className="h-3.5 w-3.5" aria-hidden /> Recent
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          className="z-50 max-h-80 min-w-56 overflow-auto rounded-md border bg-popover p-1 text-[13px] text-popover-foreground shadow-md"
        >
          {recent.length === 0 ? (
            <div className="px-2 py-1.5 text-muted-foreground">There are no recent tables.</div>
          ) : (
            recent.map((r) => (
              <DropdownMenu.Item key={`${r.database}.${r.table}`} asChild>
                <Link
                  href={`/db/${enc(r.database)}/tables/${enc(r.table)}`}
                  className="flex cursor-default items-center gap-1.5 rounded px-2 py-1 font-mono text-xs outline-none data-[highlighted]:bg-accent"
                >
                  <Table2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <span className="text-muted-foreground">{r.database}.</span>
                  {r.table}
                </Link>
              </DropdownMenu.Item>
            ))
          )}
          {recent.length > 0 && (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-border" />
              <DropdownMenu.Item
                onSelect={() => {
                  localStorage.removeItem('dbx:recent-tables');
                  window.dispatchEvent(new Event('dbx:recent-changed'));
                }}
                className="flex cursor-default items-center gap-1.5 rounded px-2 py-1 text-xs text-muted-foreground outline-none data-[highlighted]:bg-accent"
              >
                <X className="h-3.5 w-3.5" aria-hidden /> Clear
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
