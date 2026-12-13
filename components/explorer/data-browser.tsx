'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Copy, CornerLeftUp,
  Download, KeyRound, Loader2, Pencil, Printer, RefreshCw, SlidersHorizontal, SquareTerminal, Trash2,
} from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorMessage, SuccessMessage } from '@/components/pma/panel';
import { RowDialog } from '@/components/rows/row-dialog';
import { DeleteRowsDialog } from '@/components/rows/delete-rows-dialog';
import { keyFromCells, keyId, type RowKey } from '@/lib/rows/client';
import { cn } from '@/lib/utils';
import { useTableUrlState } from '@/hooks/use-table-url-state';
import { useTableRows } from '@/hooks/use-table-rows';
import { formatInt, isNumericType } from '@/lib/explorer/format';
import { PAGE_SIZES, type Filter, type RowsTotal, type TableStructure } from '@/lib/explorer/types';
import type { RowsParams } from '@/lib/explorer/client';
import type { CellValue } from '@/lib/query/types';
import { quoteId, quoteString } from '@/lib/schema/ddl';
import { FilterBar } from './filter-bar';
import { CellView } from './cell-view';
import { isBinaryType } from '@/lib/rows/column-kinds';
import { HelpTip } from '@/components/help/help-tip';

const enc = encodeURIComponent;
const selectCls = 'h-7 rounded border bg-background px-1.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

type DialogState =
  | { kind: 'edit'; key: RowKey }
  | { kind: 'copy'; key: RowKey }
  | { kind: 'insert' }
  | { kind: 'delete'; keys: RowKey[] }
  | null;

/** The SQL phpMyAdmin shows above the grid (display only: the API builds the real, parameterized query). */
function displaySql(table: string, s: RowsParams, pk: string[]): string {
  const lit = (v: string) => quoteString(v);
  const like = (v: string) => v.replace(/[\\%_]/g, '\\$&');
  const where = s.filters.map((f: Filter) => {
    const c = quoteId(f.column);
    switch (f.op) {
      case 'eq': return `${c} = ${lit(f.value)}`;
      case 'neq': return `${c} <> ${lit(f.value)}`;
      case 'lt': return `${c} < ${lit(f.value)}`;
      case 'lte': return `${c} <= ${lit(f.value)}`;
      case 'gt': return `${c} > ${lit(f.value)}`;
      case 'gte': return `${c} >= ${lit(f.value)}`;
      case 'contains': return `${c} LIKE ${lit(`%${like(f.value)}%`)}`;
      case 'starts': return `${c} LIKE ${lit(`${like(f.value)}%`)}`;
      case 'ends': return `${c} LIKE ${lit(`%${like(f.value)}`)}`;
      case 'in': return `${c} IN (${f.value.split(',').map((v) => lit(v.trim())).filter((v) => v !== "''").join(', ')})`;
      case 'null': return `${c} IS NULL`;
      case 'notnull': return `${c} IS NOT NULL`;
    }
  });
  let sql = `SELECT * FROM ${quoteId(table)}`;
  if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
  if (s.sort) sql += ` ORDER BY ${quoteId(s.sort)} ${s.dir === 'desc' ? 'DESC' : 'ASC'}`;
  else if (pk.length && s.dir === 'desc') sql += ` ORDER BY ${pk.map((k) => `${quoteId(k)} DESC`).join(', ')}`;
  return sql;
}

function describeTotal(t: RowsTotal | undefined): string {
  if (!t || t.value == null) return 'unknown';
  if (t.capped) return `more than ${formatInt(t.value)}`;
  return t.exact ? formatInt(t.value) : `~${formatInt(t.value)}`;
}

const cellText = (v: CellValue): string =>
  v === null ? 'NULL' : typeof v === 'string' || typeof v === 'number' ? String(v) : '$binary' in v ? `0x${v.hex}` : v.preview;

export function DataBrowser({ database, structure }: { database: string; structure: TableStructure }) {
  const [state, setState] = useTableUrlState();
  const { data, error, isPending, isFetching, isPlaceholderData, refetch } = useTableRows(database, structure.table.name, state);
  const { columns, primaryKey, indexes } = structure;
  const table = structure.table.name;
  const base = `/db/${enc(database)}/tables/${enc(table)}`;
  const pkSet = new Set(primaryKey);
  const editable = structure.table.kind === 'table' && primaryKey.length > 0;

  const [selected, setSelected] = useState<Map<string, RowKey>>(new Map());
  const [dialog, setDialog] = useState<DialogState>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [quick, setQuick] = useState(''); // phpMyAdmin's "Filter rows: Search this table" (current page only)
  const [extra, setExtra] = useState(state.filters.length > 0);

  // Selection belongs to the rows on screen: reset it when page/sort/filter changes
  const viewKey = JSON.stringify(state);
  const [selectionView, setSelectionView] = useState(viewKey);
  if (selectionView !== viewKey) {
    setSelectionView(viewKey);
    setSelected(new Map());
  }

  const rowKeys = useMemo(() => (editable && data ? data.rows.map((r) => keyFromCells(structure, r)) : []), [editable, data, structure]);
  const visibleIdx = useMemo(() => {
    const all = data?.rows.map((_, i) => i) ?? [];
    const q = quick.trim().toLowerCase();
    if (!q || !data) return all;
    return all.filter((i) => data.rows[i].some((c) => cellText(c).toLowerCase().includes(q)));
  }, [data, quick]);
  const selectable = visibleIdx.map((i) => rowKeys[i]).filter((k): k is RowKey => !!k);
  const allSelected = selectable.length > 0 && selectable.every((k) => selected.has(keyId(k)));
  const someSelected = selectable.some((k) => selected.has(keyId(k)));
  const toggleRow = (k: RowKey, on: boolean) =>
    setSelected((m) => {
      const next = new Map(m);
      if (on) next.set(keyId(k), k);
      else next.delete(keyId(k));
      return next;
    });
  const toggleAll = (on: boolean) => setSelected(on ? new Map(selectable.map((k) => [keyId(k), k])) : new Map());
  const done = (message: string) => {
    setDialog(null);
    setSelected(new Map());
    setFlash(message);
  };

  const toggleSort = (col: string) => {
    if (state.sort !== col) setState({ sort: col, dir: 'asc', page: 1 });
    else if (state.dir === 'asc') setState({ dir: 'desc', page: 1 });
    else setState({ sort: undefined, dir: 'asc', page: 1 });
  };

  const sql = displaySql(table, state, primaryKey);
  const total = data?.total;
  const lastPage = total?.exact && total.value != null ? Math.max(1, Math.ceil(total.value / state.pageSize)) : null;
  const rowCount = data?.rows.length ?? 0;
  const from = (state.page - 1) * state.pageSize;
  const filtersQs = state.filters.length ? `?filters=${enc(JSON.stringify(state.filters))}` : '';

  // "Export" of the checked rows: an IN filter on a single-column primary key
  const pkCol = primaryKey.length === 1 ? primaryKey[0] : null;
  const selectedIds = pkCol ? [...selected.values()].map((k) => k[pkCol]) : [];
  const exportSelectedHref =
    pkCol && selectedIds.length && selectedIds.every((v) => v.kind === 'text' && !v.text.includes(','))
      ? `${base}/export?filters=${enc(JSON.stringify([{ column: pkCol, op: 'in', value: selectedIds.map((v) => (v.kind === 'text' ? v.text : '')).join(',') }]))}`
      : null;

  const nav = (
    <Navigation
      page={state.page}
      pageSize={state.pageSize}
      lastPage={lastPage}
      hasNext={lastPage != null ? state.page < lastPage : rowCount === state.pageSize}
      disabled={isPending}
      onPage={(page) => setState({ page })}
      onPageSize={(pageSize) => setState({ pageSize, page: 1 })}
    />
  );

  const editLinks = (key: RowKey | null, r: number) => (
    <span className="inline-flex items-center gap-2.5 text-xs whitespace-nowrap">
      <button type="button" disabled={!key} onClick={() => key && setDialog({ kind: 'edit', key })} className="inline-flex items-center gap-1 text-link hover:underline disabled:text-muted-foreground" aria-label={`Edit row ${r + 1}`}>
        <Pencil className="h-3 w-3" aria-hidden /> Edit
      </button>
      <button type="button" disabled={!key} onClick={() => key && setDialog({ kind: 'copy', key })} className="inline-flex items-center gap-1 text-link hover:underline disabled:text-muted-foreground" aria-label={`Copy row ${r + 1}`}>
        <Copy className="h-3 w-3" aria-hidden /> Copy
      </button>
      <button type="button" disabled={!key} onClick={() => key && setDialog({ kind: 'delete', keys: [key] })} className="inline-flex items-center gap-1 text-destructive hover:underline disabled:text-muted-foreground" aria-label={`Delete row ${r + 1}`}>
        <Trash2 className="h-3 w-3" aria-hidden /> Delete
      </button>
    </span>
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {flash && <SuccessMessage message={flash} onDismiss={() => setFlash(null)} />}

      {error ? (
        <ErrorMessage sql={sql}>
          <span>{error.message}</span>{' '}
          <button type="button" className="pma-link" onClick={() => refetch()}>Retry</button>
        </ErrorMessage>
      ) : data ? (
        <div className="pma-success" role="status" aria-live="polite">
          {isFetching ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-success" aria-hidden /> : <span className="mt-0.5 text-success" aria-hidden>✓</span>}
          <span>
            {rowCount === 0
              ? `${state.filters.length ? 'No rows match the current conditions' : 'MySQL returned an empty result set (i.e. zero rows)'}. (Query took ${(data.elapsedMs / 1000).toFixed(4)} seconds.)`
              : `Showing rows ${formatInt(from)} - ${formatInt(from + rowCount - 1)} (${describeTotal(total)} total, Query took ${(data.elapsedMs / 1000).toFixed(4)} seconds.)`}
          </span>
        </div>
      ) : (
        <Skeleton className="h-9 w-full" />
      )}

      <div className="space-y-1">
        <pre className="pma-sql">{sql}</pre>
        <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span>[ <Link href={`${base}/sql?sql=${enc(sql + ';')}`} className="pma-link">Edit inline</Link> ]</span>
          <span>[ <Link href={`${base}/search`} className="pma-link">Search</Link> ]</span>
          <span>[ <Link href={`${base}/export${filtersQs}`} className="pma-link">Export</Link> ]</span>
          <span>[ <button type="button" className="pma-link" onClick={() => refetch()}>Refresh</button> ]</span>
        </p>
      </div>

      {primaryKey.length === 0 && structure.table.kind === 'table' && (
        <p className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-500">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          This table has no primary key: rows can&apos;t be edited here, and row order between pages isn&apos;t guaranteed.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border bg-panel-head/40 px-2 py-1.5 text-[13px]">
        {nav}
        <label className="flex items-center gap-1.5">
          Filter rows:
          <input
            type="search"
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            placeholder="Search this table"
            className="h-7 w-48 rounded border bg-background px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <HelpTip label="Filter rows" href="/help/browsing#the-browse-tab" className="-ml-3">
          Hides rows on this page that don&apos;t contain the text. It doesn&apos;t query the database: to search the
          whole table, use Extra options or the Search tab.
        </HelpTip>
        <label className="flex items-center gap-1.5">
          Sort by key:
          <select
            className={selectCls}
            value={state.sort ? `${state.sort}|${state.dir}` : ''}
            onChange={(e) => {
              const [col, dir] = e.target.value.split('|');
              setState(col ? { sort: col, dir: dir as 'asc' | 'desc', page: 1 } : { sort: undefined, dir: 'asc', page: 1 });
            }}
          >
            <option value="">None</option>
            {indexes
              .filter((ix) => ix.columns[0]?.name)
              .flatMap((ix) => [
                <option key={ix.name + 'a'} value={`${ix.columns[0].name}|asc`}>{ix.name} (ASC)</option>,
                <option key={ix.name + 'd'} value={`${ix.columns[0].name}|desc`}>{ix.name} (DESC)</option>,
              ])}
            {state.sort && !indexes.some((ix) => ix.columns[0]?.name === state.sort) && (
              <option value={`${state.sort}|${state.dir}`}>{state.sort} ({state.dir.toUpperCase()})</option>
            )}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setExtra((v) => !v)} aria-expanded={extra}>
          <SlidersHorizontal className="mr-1 h-3.5 w-3.5" aria-hidden /> Extra options{state.filters.length ? ` (${state.filters.length} condition${state.filters.length === 1 ? '' : 's'})` : ''}
        </Button>
        {editable && (
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setDialog({ kind: 'insert' })}>
            Insert row
          </Button>
        )}
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => refetch()} disabled={isFetching} aria-label="Refresh rows">
          <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} aria-hidden />
        </Button>
      </div>
      {extra && (
        <div className="rounded-md border p-3">
          <FilterBar columns={columns} filters={state.filters} onChange={(filters) => setState({ filters, page: 1 })} />
        </div>
      )}

      <div className="relative overflow-x-auto rounded-md border" aria-busy={isFetching}>
        <table className="pma-table">
          <caption className="sr-only">Rows of {table}. Column headers sort the table.</caption>
          <thead>
            <tr>
              {editable && (
                <th scope="col" colSpan={2} className="sticky left-0 z-10">
                  <span className="sr-only">Row actions</span>
                </th>
              )}
              {columns.map((c) => {
                const sorted = state.sort === c.name ? state.dir : null;
                const Icon = sorted === 'desc' ? ArrowDown : ArrowUp;
                return (
                  <th key={c.name} scope="col" aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'} className={cn(isNumericType(c.dataType) && 'text-right')}>
                    <button
                      type="button"
                      onClick={() => toggleSort(c.name)}
                      title={`${c.columnType}${c.comment ? ` — ${c.comment}` : ''}`}
                      className="inline-flex items-center gap-1 font-semibold text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {pkSet.has(c.name) && <KeyRound className="h-3 w-3 text-amber-500" aria-label="Primary key" />}
                      {c.name}
                      {sorted && <Icon className="h-3 w-3" aria-hidden />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={cn(isPlaceholderData && 'opacity-60 transition-opacity')}>
            {isPending ? (
              Array.from({ length: 8 }, (_, r) => (
                <tr key={r}>
                  {editable && <td colSpan={2} />}
                  {columns.map((c) => <td key={c.name}><Skeleton className="h-4 w-20" /></td>)}
                </tr>
              ))
            ) : visibleIdx.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (editable ? 2 : 0)} className="py-10 text-center text-muted-foreground">
                  {quick ? `No rows on this page contain “${quick}”.` : state.filters.length ? 'No rows match the current conditions.' : 'This table is empty.'}
                </td>
              </tr>
            ) : (
              visibleIdx.map((r) => {
                const row = data!.rows[r];
                const key = rowKeys[r] ?? null;
                const marked = !!key && selected.has(keyId(key));
                return (
                  <tr key={key ? keyId(key) : r} data-marked={marked} aria-selected={editable ? marked : undefined} onDoubleClick={key ? () => setDialog({ kind: 'edit', key }) : undefined}>
                    {editable && (
                      <>
                        <td className="w-6">
                          <Checkbox checked={marked} onCheckedChange={(v) => key && toggleRow(key, v === true)} disabled={!key} aria-label={`Select row ${r + 1}`} />
                        </td>
                        <td>{editLinks(key, r)}</td>
                      </>
                    )}
                    {row.map((cell, i) => (
                      <td key={columns[i]?.name ?? i} className={cn('max-w-[28rem] truncate whitespace-nowrap', columns[i] && isNumericType(columns[i].dataType) && 'text-right')}>
                        <CellView
                          value={cell}
                          blobHref={
                            key && columns[i] && isBinaryType(columns[i].dataType) && cell !== null && typeof cell === 'object' && '$binary' in cell
                              ? `/api/blob?db=${enc(database)}&table=${enc(table)}&column=${enc(columns[i].name)}&key=${enc(JSON.stringify(key))}`
                              : undefined
                          }
                        />
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {editable && rowCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <CornerLeftUp className="h-4 w-4 text-muted-foreground" aria-hidden />
          <label className="flex items-center gap-1.5">
            <Checkbox checked={allSelected ? true : someSelected ? 'indeterminate' : false} onCheckedChange={(v) => toggleAll(v === true)} disabled={!selectable.length} />
            Check all
          </label>
          <span className="italic text-muted-foreground">With selected:</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-destructive hover:underline disabled:text-muted-foreground disabled:no-underline"
            disabled={selected.size === 0}
            onClick={() => setDialog({ kind: 'delete', keys: [...selected.values()] })}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
          </button>
          {exportSelectedHref ? (
            <Link href={exportSelectedHref} className="inline-flex items-center gap-1 text-link hover:underline">
              <Download className="h-3.5 w-3.5" aria-hidden /> Export
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 text-muted-foreground" title={pkCol ? 'Select rows first' : 'Needs a single-column primary key'}>
              <Download className="h-3.5 w-3.5" aria-hidden /> Export
            </span>
          )}
          {selected.size > 0 && <span className="text-muted-foreground">({selected.size} selected)</span>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border bg-panel-head/40 px-2 py-1.5 text-[13px]">{nav}</div>

      <fieldset className="rounded-md border px-3 pt-1 pb-2">
        <legend className="px-1 text-sm font-medium">Query results operations</legend>
        <div className="flex flex-wrap gap-5 text-[13px]">
          <button type="button" className="inline-flex items-center gap-1 text-link hover:underline" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" aria-hidden /> Print
          </button>
          <Link href={`${base}/export${filtersQs}`} className="inline-flex items-center gap-1 text-link hover:underline">
            <Download className="h-3.5 w-3.5" aria-hidden /> Export
          </Link>
          <Link href={`${base}/sql?sql=${enc(sql + ';')}`} className="inline-flex items-center gap-1 text-link hover:underline">
            <SquareTerminal className="h-3.5 w-3.5" aria-hidden /> Open in SQL editor
          </Link>
        </div>
      </fieldset>

      {dialog?.kind === 'insert' && <RowDialog database={database} structure={structure} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.kind === 'edit' && <RowDialog database={database} structure={structure} rowKey={dialog.key} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.kind === 'copy' && <RowDialog database={database} structure={structure} rowKey={dialog.key} initialAsNew onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.kind === 'delete' && <DeleteRowsDialog database={database} structure={structure} keys={dialog.keys} onClose={() => setDialog(null)} onDeleted={done} />}
    </div>
  );
}

function Navigation({
  page,
  pageSize,
  lastPage,
  hasNext,
  disabled,
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  lastPage: number | null;
  hasNext: boolean;
  disabled: boolean;
  onPage: (p: number) => void;
  onPageSize: (s: number) => void;
}) {
  // Page dropdown like phpMyAdmin: all pages when few, otherwise a window plus first/last
  const pages = useMemo(() => {
    if (lastPage == null) return [page];
    if (lastPage <= 200) return Array.from({ length: lastPage }, (_, i) => i + 1);
    const set = new Set<number>([1, lastPage]);
    for (let p = Math.max(1, page - 50); p <= Math.min(lastPage, page + 50); p++) set.add(p);
    for (let p = 100; p < lastPage; p += Math.max(100, Math.floor(lastPage / 50 / 100) * 100)) set.add(p);
    return [...set].sort((a, b) => a - b);
  }, [lastPage, page]);
  const btn = 'inline-flex h-7 w-7 items-center justify-center rounded border bg-background hover:bg-accent disabled:opacity-40 disabled:hover:bg-background';

  return (
    <nav aria-label="Pagination" className="flex items-center gap-1.5">
      <button type="button" className={btn} onClick={() => onPage(1)} disabled={disabled || page <= 1} aria-label="First page"><ChevronsLeft className="h-4 w-4" /></button>
      <button type="button" className={btn} onClick={() => onPage(page - 1)} disabled={disabled || page <= 1} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
      <select className={selectCls} value={page} onChange={(e) => onPage(Number(e.target.value))} disabled={disabled || pages.length <= 1} aria-label="Page">
        {pages.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>
      <button type="button" className={btn} onClick={() => onPage(page + 1)} disabled={disabled || !hasNext} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
      <button type="button" className={btn} onClick={() => lastPage && onPage(lastPage)} disabled={disabled || lastPage == null || page >= lastPage} aria-label="Last page"><ChevronsRight className="h-4 w-4" /></button>
      <label className="ml-3 flex items-center gap-1.5">
        Number of rows:
        <select className={selectCls} value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} disabled={disabled}>
          {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
    </nav>
  );
}
