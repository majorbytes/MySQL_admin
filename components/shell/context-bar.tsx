'use client';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import {
  Activity, ArrowDownToLine, ArrowUpFromLine, Braces, CircleHelp, Clock, Columns3, Database, Eye, FileCode2, Filter, Gauge, ListTree, PencilRuler, Plus, Search, Server, Settings2, SlidersHorizontal, SquareTerminal, Table2, Users, Workflow, Wrench, Zap, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { decodeParam } from '@/lib/params';
import { useNavTables } from '@/hooks/use-nav-tables';
import { helpHref } from '@/lib/help/context';

interface Tab {
  label: string;
  href: string;
  icon: LucideIcon;
}

const enc = encodeURIComponent;

function serverTabs(): Tab[] {
  return [
    { label: 'Databases', href: '/server/databases', icon: Database },
    { label: 'SQL', href: '/server/sql', icon: SquareTerminal },
    { label: 'Status', href: '/server/status', icon: Activity },
    { label: 'User accounts', href: '/server/users', icon: Users },
    { label: 'Export', href: '/server/export', icon: ArrowUpFromLine },
    { label: 'Import', href: '/server/import', icon: ArrowDownToLine },
    { label: 'Variables', href: '/server/variables', icon: SlidersHorizontal },
    { label: 'Processes', href: '/server/status/processes', icon: Gauge },
  ];
}

function databaseTabs(db: string): Tab[] {
  const b = `/db/${enc(db)}`;
  return [
    { label: 'Structure', href: b, icon: ListTree },
    { label: 'SQL', href: `${b}/sql`, icon: SquareTerminal },
    { label: 'Search', href: `${b}/search`, icon: Search },
    { label: 'Query', href: `${b}/query`, icon: Filter },
    { label: 'Export', href: `${b}/export`, icon: ArrowUpFromLine },
    { label: 'Import', href: `${b}/import`, icon: ArrowDownToLine },
    { label: 'Operations', href: `${b}/operations`, icon: Wrench },
    { label: 'Routines', href: `${b}/routines`, icon: Braces },
    { label: 'Events', href: `${b}/events`, icon: Clock },
    { label: 'Triggers', href: `${b}/triggers`, icon: Zap },
    { label: 'Designer', href: `${b}/designer`, icon: Workflow },
    { label: 'New table', href: `${b}/create-table`, icon: Plus },
  ];
}

function tableTabs(db: string, table: string, isView: boolean): Tab[] {
  const b = `/db/${enc(db)}/tables/${enc(table)}`;
  const tabs: (Tab & { tableOnly?: boolean })[] = [
    { label: 'Browse', href: b, icon: Table2 },
    { label: 'Structure', href: `${b}/structure`, icon: Columns3 },
    { label: 'SQL', href: `${b}/sql`, icon: SquareTerminal },
    { label: 'Search', href: `${b}/search`, icon: Search },
    { label: 'Insert', href: `${b}/insert`, icon: PencilRuler, tableOnly: true },
    { label: 'Export', href: `${b}/export`, icon: ArrowUpFromLine },
    { label: 'Import', href: `${b}/import`, icon: ArrowDownToLine, tableOnly: true },
    { label: 'Operations', href: `${b}/operations`, icon: Settings2 },
    { label: 'Triggers', href: `${b}/triggers`, icon: Zap, tableOnly: true },
  ];
  return tabs.filter((t) => !(isView && t.tableOnly));
}

/** Breadcrumb ("Server: host » Database: x » Table: y") plus the tab row for the current level. */
export function ContextBar({ host }: { host: string }) {
  const params = useParams<{ database?: string; table?: string }>();
  const pathname = usePathname();
  const database = params.database ? decodeParam(params.database) : null;
  const table = params.table ? decodeParam(params.table) : null;
  const { data: tables } = useNavTables(table ? database : null);
  const kind = table ? tables?.find((t) => t.name === table)?.kind : undefined;
  const isView = !!kind && kind !== 'table';

  const tabs = database && table ? tableTabs(database, table, isView) : database ? databaseTabs(database) : serverTabs();
  // Longest matching tab wins (so ".../structure" beats the Browse base path)
  const active = tabs
    .filter((t) => pathname === t.href || pathname.startsWith(t.href + '/'))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <header className="shrink-0">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 overflow-x-auto bg-crumb px-3 py-1 text-[13px] whitespace-nowrap text-crumb-foreground">
        <Server className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
        <Link href="/server" className="hover:underline">
          Server: <span className="font-medium">{host}</span>
        </Link>
        {database && (
          <>
            <span aria-hidden className="opacity-60">»</span>
            <Database className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
            <Link href={`/db/${enc(database)}`} className="hover:underline">
              Database: <span className="font-medium">{database}</span>
            </Link>
          </>
        )}
        {database && table && (
          <>
            <span aria-hidden className="opacity-60">»</span>
            {isView ? <Eye className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden /> : <Table2 className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />}
            <Link href={`/db/${enc(database)}/tables/${enc(table)}`} className="hover:underline">
              {isView ? 'View' : 'Table'}: <span className="font-medium">{table}</span>
            </Link>
          </>
        )}
      </nav>
      <nav aria-label="Sections" className="flex flex-wrap items-end gap-0.5 border-b bg-panel-head/50 px-2 pt-1.5">
        {tabs.map((t) => {
          const on = t.href === active;
          const Icon = t.icon;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={on ? 'page' : undefined}
              className={cn(
                '-mb-px flex items-center gap-1.5 rounded-t-md border border-transparent px-3 py-1.5 text-[13px] font-medium whitespace-nowrap outline-none',
                'text-link hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring',
                on && 'border-border border-b-background bg-background text-foreground hover:bg-background',
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {t.label}
            </Link>
          );
        })}
        {!database && (
          <Link
            href="/server"
            aria-current={pathname === '/server' ? 'page' : undefined}
            className={cn(
              '-mb-px ml-auto flex items-center gap-1.5 rounded-t-md border border-transparent px-3 py-1.5 text-[13px] text-link hover:bg-background/60',
              pathname === '/server' && 'border-border border-b-background bg-background text-foreground',
            )}
          >
            <FileCode2 className="h-3.5 w-3.5" aria-hidden /> Server info
          </Link>
        )}
        <a
          href={helpHref(pathname)}
          target="_blank"
          rel="noreferrer"
          title="Help for this screen (opens in a new tab)"
          className={cn(
            '-mb-px flex items-center gap-1.5 rounded-t-md border border-transparent px-3 py-1.5 text-[13px] text-muted-foreground hover:bg-background/60 hover:text-link',
            database && 'ml-auto',
          )}
        >
          <CircleHelp className="h-3.5 w-3.5" aria-hidden /> Help
        </a>
      </nav>
    </header>
  );
}
