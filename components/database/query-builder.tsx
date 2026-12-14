'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeftToLine, ArrowRightToLine, Copy, Eraser, Link2, Play, Plus, SquareTerminal, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Panel } from '@/components/pma/panel';
import { HelpTip } from '@/components/help/help-tip';
import {
  AGGREGATES, buildQuery, emptyColumn, initialState, sanitizeState,
  type Aggregate, type QbColumn, type QbModel, type QbState, type SortDir,
} from '@/lib/query-builder/build';
import { scoped } from '@/lib/server-scope';
import { cn } from '@/lib/utils';

const selectCls =
  'h-7 w-full rounded-md border bg-background px-1.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring';
const enc = encodeURIComponent;
const storageKey = (db: string) => scoped(`dbx:qb:${db}`);

function load(model: QbModel): QbState {
  try {
    const raw = localStorage.getItem(storageKey(model.database));
    if (raw) return sanitizeState(model, JSON.parse(raw) as QbState);
  } catch {
    // Missing or unreadable: start fresh
  }
  return initialState();
}

export function QueryBuilder({ model }: { model: QbModel }) {
  const router = useRouter();
  const [state, setState] = useState<QbState>(initialState);
  const [loaded, setLoaded] = useState(false);
  const [copied, setCopied] = useState(false);
  const db = model.database;

  // Restore the last grid for this database (browser storage is client-only)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from localStorage
    setState(load(model));
    setLoaded(true);
  }, [model]);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey(db), JSON.stringify(state));
    } catch {
      // Storage full or blocked: the grid still works for this visit
    }
  }, [db, loaded, state]);

  const result = useMemo(() => buildQuery(model, state), [model, state]);
  const linked = useMemo(() => {
    // Tables reachable by a foreign key from the ones in use (shown as a hint)
    const s = new Set<string>();
    for (const r of model.relations) {
      if (r.refDatabase !== db) continue;
      if (result.tables.includes(r.table)) s.add(r.refTable);
      if (result.tables.includes(r.refTable)) s.add(r.table);
    }
    for (const t of result.tables) s.delete(t);
    return s;
  }, [model.relations, db, result.tables]);

  const setCol = (i: number, patch: Partial<QbColumn>) =>
    setState((s) => ({ ...s, columns: s.columns.map((c, k) => (k === i ? { ...c, ...patch } : c)) }));
  const setCriteria = (i: number, row: number, value: string) =>
    setState((s) => ({
      ...s,
      columns: s.columns.map((c, k) => (k === i ? { ...c, criteria: c.criteria.map((v, r) => (r === row ? value : v)) } : c)),
    }));
  const insertCol = (at: number) =>
    setState((s) => ({ ...s, columns: [...s.columns.slice(0, at), emptyColumn(s.rows), ...s.columns.slice(at)] }));
  const removeCol = (i: number) =>
    setState((s) => ({ ...s, columns: s.columns.length > 1 ? s.columns.filter((_, k) => k !== i) : [emptyColumn(s.rows)] }));
  const addRow = () =>
    setState((s) => (s.rows >= 10 ? s : { ...s, rows: s.rows + 1, columns: s.columns.map((c) => ({ ...c, criteria: [...c.criteria, ''] })) }));
  const removeRow = (row: number) =>
    setState((s) =>
      s.rows <= 1
        ? { ...s, columns: s.columns.map((c) => ({ ...c, criteria: [''] })) }
        : { ...s, rows: s.rows - 1, columns: s.columns.map((c) => ({ ...c, criteria: c.criteria.filter((_, r) => r !== row) })) },
    );
  const toggleTable = (t: string, on: boolean) =>
    setState((s) => ({ ...s, tables: on ? [...s.tables, t] : s.tables.filter((x) => x !== t) }));

  const sqlHref = (run: boolean) => `/db/${enc(db)}/sql?sql=${enc(result.sql)}${run ? '&run=1' : ''}`;

  if (!model.tables.length) {
    return <p className="text-sm text-muted-foreground">This database has no tables.</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Use tables" bodyClassName="flex flex-wrap gap-x-5 gap-y-1.5">
        {model.tables.map((t) => {
          const inUse = result.tables.includes(t.name);
          const ticked = state.tables.includes(t.name);
          return (
            <label key={t.name} className="inline-flex items-center gap-1.5 text-[13px]">
              <Checkbox
                checked={ticked || inUse}
                disabled={inUse && !ticked}
                onCheckedChange={(v) => toggleTable(t.name, v === true)}
                aria-label={`Use table ${t.name}`}
              />
              <span className={cn('font-mono', t.view && 'italic')}>{t.name}</span>
              {linked.has(t.name) && (
                <span title="Linked by a foreign key to a table in use" className="text-link">
                  <Link2 className="h-3.5 w-3.5" aria-label="linked" />
                </span>
              )}
            </label>
          );
        })}
      </Panel>

      <Panel
        title={
          <>
            Query by example
            <HelpTip label="Help: Query by example" href="/help/databases#building-a-query">
              Pick a column in each grid column. Untick <b>Show</b> to use a column only for criteria or sorting. Cells in
              one criteria row must all match (AND); separate rows are alternatives (OR). Write a value (<code>shipped</code>,{' '}
              <code>42</code>) or start with an operator (<code>&gt; 100</code>, <code>LIKE &apos;A%&apos;</code>,{' '}
              <code>IS NULL</code>). Tables are joined along their foreign keys.
            </HelpTip>
          </>
        }
        bodyClassName="overflow-x-auto p-0"
      >
        <table className="pma-table text-[13px]" data-testid="qbe-grid">
          <tbody>
            <tr>
              <th className="w-28 text-left">Column</th>
              {state.columns.map((c, i) => (
                <td key={i} className="min-w-44 align-top">
                  <select
                    aria-label={`Column ${i + 1}`}
                    value={c.field}
                    onChange={(e) => setCol(i, { field: e.target.value })}
                    className={cn(selectCls, 'font-mono')}
                  >
                    <option value="">—</option>
                    {model.tables.map((t) => (
                      <optgroup key={t.name} label={t.name}>
                        <option value={`${t.name}.*`}>{t.name}.*</option>
                        {t.columns.map((col) => (
                          <option key={col} value={`${t.name}.${col}`}>
                            {t.name}.{col}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </td>
              ))}
            </tr>
            <tr>
              <th className="text-left">Alias</th>
              {state.columns.map((c, i) => (
                <td key={i}>
                  <Input aria-label={`Alias ${i + 1}`} value={c.alias} onChange={(e) => setCol(i, { alias: e.target.value })} className="h-7 font-mono" maxLength={64} />
                </td>
              ))}
            </tr>
            <tr>
              <th className="text-left">Show</th>
              {state.columns.map((c, i) => (
                <td key={i}>
                  <Checkbox aria-label={`Show column ${i + 1}`} checked={c.show} onCheckedChange={(v) => setCol(i, { show: v === true })} />
                </td>
              ))}
            </tr>
            <tr>
              <th className="text-left">Aggregate</th>
              {state.columns.map((c, i) => (
                <td key={i}>
                  <select aria-label={`Aggregate ${i + 1}`} value={c.aggregate} onChange={(e) => setCol(i, { aggregate: e.target.value as Aggregate })} className={selectCls}>
                    <option value="">—</option>
                    {AGGREGATES.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </td>
              ))}
            </tr>
            <tr>
              <th className="text-left">Sort</th>
              {state.columns.map((c, i) => (
                <td key={i}>
                  <div className="flex gap-1">
                    <select aria-label={`Sort ${i + 1}`} value={c.sort} onChange={(e) => setCol(i, { sort: e.target.value as SortDir })} className={selectCls}>
                      <option value="">—</option>
                      <option value="ASC">Ascending</option>
                      <option value="DESC">Descending</option>
                    </select>
                    <Input
                      aria-label={`Sort order ${i + 1}`}
                      title="Sort order (1 = sort by this first)"
                      placeholder="#"
                      inputMode="numeric"
                      value={c.sortOrder}
                      onChange={(e) => setCol(i, { sortOrder: e.target.value.replace(/\D/g, '').slice(0, 2) })}
                      className="h-7 w-10 px-1 text-center"
                      disabled={!c.sort}
                    />
                  </div>
                </td>
              ))}
            </tr>
            {Array.from({ length: state.rows }, (_, row) => (
              <tr key={row}>
                <th className="text-left">
                  <span className="inline-flex items-center gap-1">
                    {row === 0 ? 'Criteria' : 'Or'}
                    {state.rows > 1 && (
                      <button
                        type="button"
                        onClick={() => removeRow(row)}
                        aria-label={`Remove criteria row ${row + 1}`}
                        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                </th>
                {state.columns.map((c, i) => (
                  <td key={i}>
                    <Input
                      aria-label={`Criteria row ${row + 1} column ${i + 1}`}
                      value={c.criteria[row] ?? ''}
                      onChange={(e) => setCriteria(i, row, e.target.value)}
                      className="h-7 font-mono"
                      placeholder={row === 0 && c.field && !c.field.endsWith(".*") ? "e.g. > 100" : undefined}
                      disabled={!c.field || c.field.endsWith('.*')}
                    />
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th className="text-left">Modify</th>
              {state.columns.map((_, i) => (
                <td key={i}>
                  <div className="flex gap-0.5 text-muted-foreground">
                    <button type="button" onClick={() => insertCol(i)} aria-label={`Insert a column before ${i + 1}`} title="Insert before" className="rounded p-1 hover:bg-muted hover:text-foreground">
                      <ArrowLeftToLine className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => insertCol(i + 1)} aria-label={`Insert a column after ${i + 1}`} title="Insert after" className="rounded p-1 hover:bg-muted hover:text-foreground">
                      <ArrowRightToLine className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => removeCol(i)} aria-label={`Delete column ${i + 1}`} title="Delete" className="ml-auto rounded p-1 hover:bg-muted hover:text-destructive">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t px-3 py-2 text-[13px]">
          <Button type="button" variant="outline" size="sm" className="h-7" onClick={() => insertCol(state.columns.length)}>
            <Plus className="h-3.5 w-3.5" /> Add column
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-7" onClick={addRow} disabled={state.rows >= 10}>
            <Plus className="h-3.5 w-3.5" /> Add criteria row
          </Button>
          <label className="inline-flex items-center gap-1.5">
            <Checkbox checked={state.distinct} onCheckedChange={(v) => setState((s) => ({ ...s, distinct: v === true }))} />
            DISTINCT
          </label>
          <label className="inline-flex items-center gap-1.5">
            Join
            <select
              aria-label="Join type"
              value={state.join}
              onChange={(e) => setState((s) => ({ ...s, join: e.target.value === 'LEFT' ? 'LEFT' : 'INNER' }))}
              className={cn(selectCls, 'w-auto')}
            >
              <option value="INNER">INNER JOIN (matching rows only)</option>
              <option value="LEFT">LEFT JOIN (keep rows without a match)</option>
            </select>
          </label>
          <Button type="button" variant="ghost" size="sm" className="ml-auto h-7" onClick={() => setState(initialState())}>
            <Eraser className="h-3.5 w-3.5" /> Reset
          </Button>
        </div>
      </Panel>

      <Panel
        title={<>SQL query on database <span className="ml-1 font-mono">{db}</span>:</>}
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!result.sql}
              onClick={async () => {
                await navigator.clipboard.writeText(result.sql).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={!result.sql} onClick={() => router.push(sqlHref(false))}>
              <SquareTerminal className="h-3.5 w-3.5" /> Edit in SQL tab
            </Button>
            <Button type="button" size="sm" disabled={!result.sql} onClick={() => router.push(sqlHref(true))}>
              <Play className="h-3.5 w-3.5" /> Submit query
            </Button>
          </div>
        }
      >
        {result.warnings.map((w) => (
          <p key={w} role="note" className="mb-2 flex items-start gap-1.5 text-[13px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {w}
          </p>
        ))}
        {result.sql ? (
          <pre className="pma-sql whitespace-pre-wrap" data-testid="qbe-sql">
            {result.sql}
          </pre>
        ) : null}
      </Panel>
    </div>
  );
}
