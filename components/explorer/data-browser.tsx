'use client';
import { useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, KeyRound, Pencil, Plus, RefreshCw, Trash2, X,
} from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { RowDialog } from '@/components/rows/row-dialog';
import { DeleteRowsDialog } from '@/components/rows/delete-rows-dialog';
import { keyFromCells, keyId, type RowKey } from '@/lib/rows/client';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useTableUrlState } from '@/hooks/use-table-url-state';
import { useTableRows } from '@/hooks/use-table-rows';
import { formatInt, isNumericType } from '@/lib/explorer/format';
import { PAGE_SIZES, type RowsTotal, type TableStructure } from '@/lib/explorer/types';
import { FilterBar } from './filter-bar';
import { CellView } from './cell-view';

interface Props {
  database: string;
  structure: TableStructure;
}

export function DataBrowser({ database, structure }: Props) {
  const [state, setState] = useTableUrlState();
  const { data, error, isPending, isFetching, isPlaceholderData, refetch } = useTableRows(
    database,
    structure.table.name,
    state,
  );

  const { columns, primaryKey } = structure;
  const pkSet = new Set(primaryKey);
  const pkIdx = primaryKey.map((k) => columns.findIndex((c) => c.name === k));
  const hasPkKey = pkIdx.length > 0 && pkIdx.every((i) => i >= 0);

  // Row editing: tables with a primary key only (the key identifies the row)
  const editable = structure.table.kind === 'table' && primaryKey.length > 0;
  const [selected, setSelected] = useState<Map<string, RowKey>>(new Map());
  const [dialog, setDialog] = useState<{ kind: 'edit'; key: RowKey } | { kind: 'insert' } | { kind: 'delete' } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const viewKey = JSON.stringify(state);
  const [selectionView, setSelectionView] = useState(viewKey);
  if (selectionView !== viewKey) {
    // page/sort/filter changed: the selected rows are no longer on screen
    setSelectionView(viewKey);
    setSelected(new Map());
  }
  const rowKeys = useMemo(
    () => (editable && data ? data.rows.map((r) => keyFromCells(structure, r)) : []),
    [editable, data, structure],
  );
  const selectableOnPage = rowKeys.filter((k): k is RowKey => !!k);
  const allSelected = selectableOnPage.length > 0 && selectableOnPage.every((k) => selected.has(keyId(k)));
  const someSelected = selectableOnPage.some((k) => selected.has(keyId(k)));
  const toggleRow = (k: RowKey, on: boolean) =>
    setSelected((m) => {
      const next = new Map(m);
      if (on) next.set(keyId(k), k);
      else next.delete(keyId(k));
      return next;
    });
  const toggleAll = (on: boolean) => setSelected(on ? new Map(selectableOnPage.map((k) => [keyId(k), k])) : new Map());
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <FilterBar columns={columns} filters={state.filters} onChange={(filters) => setState({ filters, page: 1 })} />
        <div className="flex items-center gap-2">
          {editable && selected.size > 0 && (
            <Button variant="destructive" size="sm" onClick={() => setDialog({ kind: 'delete' })}>
              <Trash2 className="mr-1 h-4 w-4" aria-hidden /> Delete {selected.size}
            </Button>
          )}
          {editable && (
            <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'insert' })}>
              <Plus className="mr-1 h-4 w-4" aria-hidden /> Insert row
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} aria-label="Refresh rows">
            <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} aria-hidden />
          </Button>
        </div>
      </div>

      {flash && (
        <div role="status" className="flex items-center gap-2 rounded-md border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <span className="flex-1">{flash}</span>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setFlash(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {primaryKey.length === 0 && structure.table.kind === 'table' && (
        <p className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-500">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          This table has no primary key, so row order isn&apos;t guaranteed to stay the same between pages.
        </p>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Couldn&apos;t load rows</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-4">
            <span>{error.message}</span>
            <Button size="sm" variant="outline" onClick={() => refetch()}>Retry</Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="relative min-h-0 flex-1 overflow-auto rounded-md border" aria-busy={isFetching}>
        {isFetching && !isPending && (
          <div className="absolute inset-x-0 top-0 z-20 h-0.5 animate-pulse bg-primary" role="progressbar" aria-label="Loading" />
        )}
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">Rows of {structure.table.name}. Column headers are sortable.</caption>
          <thead>
            <tr>
              {editable && (
                <th scope="col" className="sticky top-0 left-0 z-20 w-16 border-b bg-muted px-3">
                  <Checkbox
                    checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                    onCheckedChange={(v) => toggleAll(v === true)}
                    disabled={!selectableOnPage.length}
                    aria-label="Select all rows on this page"
                  />
                </th>
              )}
              {columns.map((c) => {
                const sorted = state.sort === c.name ? state.dir : null;
                const Icon = sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ArrowUpDown;
                return (
                  <th
                    key={c.name}
                    scope="col"
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                    className="sticky top-0 z-10 border-b bg-muted p-0 text-left font-medium"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(c.name)}
                      className="flex w-full items-center gap-1.5 px-3 py-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      {pkSet.has(c.name) && <KeyRound className="h-3.5 w-3.5 text-amber-500" aria-label="Primary key" />}
                      <span className="flex flex-col items-start">
                        <span className="font-mono">{c.name}</span>
                        <span className="text-[10px] font-normal text-muted-foreground">{c.columnType}</span>
                      </span>
                      <Icon className={cn('ml-auto h-3.5 w-3.5', !sorted && 'opacity-30')} aria-hidden />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={cn(isPlaceholderData && 'opacity-60 transition-opacity')}>
            {isPending ? (
              Array.from({ length: 10 }, (_, r) => (
                <tr key={r}>
                  {editable && <td className="border-b px-3 py-2" />}
                  {columns.map((c) => (
                    <td key={c.name} className="border-b px-3 py-2"><Skeleton className="h-4 w-24" /></td>
                  ))}
                </tr>
              ))
            ) : data && data.rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (editable ? 1 : 0)} className="px-3 py-12 text-center text-muted-foreground">
                  {state.filters.length ? 'No rows match the current filters.' : 'This table is empty.'}
                </td>
              </tr>
            ) : (
              data?.rows.map((row, r) => {
                const key = rowKeys[r] ?? null;
                const isSelected = !!key && selected.has(keyId(key));
                return (
                <tr
                  key={hasPkKey ? pkIdx.map((i) => JSON.stringify(row[i])).join('\u0000') : r}
                  className={cn('group hover:bg-muted/40', isSelected && 'bg-primary/10 hover:bg-primary/15')}
                  onDoubleClick={key ? () => setDialog({ kind: 'edit', key }) : undefined}
                  aria-selected={editable ? isSelected : undefined}
                >
                  {editable && (
                    <td className="sticky left-0 z-[5] w-16 whitespace-nowrap border-b bg-background px-3 py-1 group-hover:bg-muted">
                      <div className="flex items-center gap-1">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(v) => key && toggleRow(key, v === true)}
                          disabled={!key}
                          aria-label={`Select row ${r + 1}`}
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          disabled={!key}
                          onClick={() => key && setDialog({ kind: 'edit', key })}
                          aria-label={`Edit row ${r + 1}`}
                          title="Edit (or double-click the row)"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  )}
                  {row.map((cell, i) => (
                    <td
                      key={columns[i]?.name ?? i}
                      className={cn(
                        'max-w-[28rem] truncate whitespace-nowrap border-b px-3 py-1.5',
                        columns[i] && isNumericType(columns[i].dataType) && 'text-right',
                      )}
                    >
                      <CellView value={cell} />
                    </td>
                  ))}
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {dialog?.kind === 'insert' && (
        <RowDialog database={database} structure={structure} onClose={() => setDialog(null)} onSaved={done} />
      )}
      {dialog?.kind === 'edit' && (
        <RowDialog database={database} structure={structure} rowKey={dialog.key} onClose={() => setDialog(null)} onSaved={done} />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteRowsDialog database={database} structure={structure} keys={[...selected.values()]} onClose={() => setDialog(null)} onDeleted={done} />
      )}

      <Pagination
        page={state.page}
        pageSize={state.pageSize}
        rowCount={data?.rows.length ?? 0}
        total={data?.total}
        elapsedMs={data?.elapsedMs}
        disabled={isPending}
        onPage={(page) => setState({ page })}
        onPageSize={(pageSize) => setState({ pageSize, page: 1 })}
      />
    </div>
  );
}

function describeTotal(t: RowsTotal | undefined): string {
  if (!t || t.value == null) return 'unknown';
  if (t.capped) return `${formatInt(t.value)}+`;
  return t.exact ? formatInt(t.value) : `~${formatInt(t.value)}`;
}

interface PaginationProps {
  page: number;
  pageSize: number;
  rowCount: number;
  total?: RowsTotal;
  elapsedMs?: number;
  disabled: boolean;
  onPage: (p: number) => void;
  onPageSize: (s: number) => void;
}

function Pagination({ page, pageSize, rowCount, total, elapsedMs, disabled, onPage, onPageSize }: PaginationProps) {
  const lastPage = total?.exact && total.value != null ? Math.max(1, Math.ceil(total.value / pageSize)) : null;
  const hasNext = lastPage != null ? page < lastPage : rowCount === pageSize;
  const from = rowCount ? (page - 1) * pageSize + 1 : 0;
  const to = (page - 1) * pageSize + rowCount;

  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-muted-foreground" aria-live="polite">
        Rows <span className="tabular-nums">{formatInt(from)}–{formatInt(to)}</span> of{' '}
        <span className="tabular-nums">{describeTotal(total)}</span>
        {elapsedMs != null && <span className="ml-2 text-xs">({elapsedMs} ms)</span>}
      </p>
      <div className="flex items-center gap-2">
        <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))} disabled={disabled}>
          <SelectTrigger className="h-8 w-[7rem]" aria-label="Rows per page">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((s) => (
              <SelectItem key={s} value={String(s)}>{s} / page</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => onPage(1)} disabled={disabled || page <= 1} aria-label="First page">
          <ChevronsLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => onPage(page - 1)} disabled={disabled || page <= 1} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="min-w-[6rem] text-center tabular-nums">
          Page {formatInt(page)}
          {lastPage != null && ` of ${formatInt(lastPage)}`}
        </span>
        <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => onPage(page + 1)} disabled={disabled || !hasNext} aria-label="Next page">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          onClick={() => lastPage && onPage(lastPage)}
          disabled={disabled || lastPage == null || page >= lastPage}
          aria-label="Last page"
        >
          <ChevronsRight className="h-4 w-4" />
        </Button>
      </div>
    </nav>
  );
}
