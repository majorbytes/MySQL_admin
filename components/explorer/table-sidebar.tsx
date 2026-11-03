'use client';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ArrowDownUp, Eye, Search, SquareTerminal, Table2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { formatCount } from '@/lib/explorer/format';
import { decodeParam } from '@/lib/params';
import { ThemeToggle } from '@/components/theme-toggle';
import type { TableSummary } from '@/lib/explorer/types';

export function TableSidebar({ database, tables }: { database: string; tables: TableSummary[] }) {
  const [query, setQuery] = useState('');
  const params = useParams<{ table?: string }>();
  const pathname = usePathname();
  const activeTable = params.table ? decodeParam(params.table) : null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? tables.filter((t) => t.name.toLowerCase().includes(q)) : tables;
  }, [query, tables]);

  const dbBase = `/db/${encodeURIComponent(database)}`;
  const base = `${dbBase}/tables/`;
  const sqlActive = pathname === `${dbBase}/sql`;
  const transferActive = pathname === `${dbBase}/transfer`;

  return (
    <nav aria-label="Tables" className="flex h-full flex-col border-r bg-muted/20">
      <div className="space-y-2 border-b p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold" title={database}>{database}</p>
          <div className="flex shrink-0 items-center gap-1">
            <ThemeToggle />
            <Link href="/connect" className="text-xs text-muted-foreground hover:underline">
              Switch
            </Link>
          </div>
        </div>
        <Link
          href={`${dbBase}/sql`}
          aria-current={sqlActive ? 'page' : undefined}
          className={cn(
            'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
            sqlActive && 'bg-accent font-medium',
          )}
        >
          <SquareTerminal className="h-4 w-4 text-muted-foreground" aria-hidden />
          SQL query
        </Link>
        <Link
          href={`${dbBase}/transfer`}
          aria-current={transferActive ? 'page' : undefined}
          className={cn(
            'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
            transferActive && 'bg-accent font-medium',
          )}
        >
          <ArrowDownUp className="h-4 w-4 text-muted-foreground" aria-hidden />
          Import / Export
        </Link>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Filter ${tables.length} ${tables.length === 1 ? 'table' : 'tables'}…`}
            aria-label="Filter tables"
            className="h-9 pl-8"
          />
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:!block">
        {tables.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">This database has no tables.</p>
        ) : filtered.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No tables match “{query}”.</p>
        ) : (
          <ul className="p-2">
            {filtered.map((t) => {
              const active = t.name === activeTable;
              const Icon = t.kind === 'table' ? Table2 : Eye;
              return (
                <li key={t.name}>
                  <Link
                    href={base + encodeURIComponent(t.name)}
                    aria-current={active ? 'page' : undefined}
                    title={t.comment || t.name}
                    className={cn(
                      'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                      active && 'bg-accent font-medium',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 truncate">{t.name}</span>
                    {t.kind !== 'table' && <span className="sr-only">(view)</span>}
                    {t.rowEstimate != null && (
                      <span
                        className="ml-auto shrink-0 pl-1 text-xs tabular-nums text-muted-foreground"
                        aria-label={`about ${t.rowEstimate} rows`}
                      >
                        ~{formatCount(t.rowEstimate)}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </ScrollArea>
    </nav>
  );
}
