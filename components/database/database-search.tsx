'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Search, Square, SquareTerminal } from 'lucide-react';
import { searchRowsAction, searchTableAction } from '@/app/actions/db-search';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Panel } from '@/components/pma/panel';
import { HelpTip } from '@/components/help/help-tip';
import { cn } from '@/lib/utils';

type Mode = 'any' | 'all' | 'phrase' | 'regexp';
const MODES: [Mode, string][] = [
  ['any', 'at least one of the words'],
  ['all', 'all of the words'],
  ['phrase', 'the exact phrase as substring'],
  ['regexp', 'as regular expression'],
];

interface Hit {
  table: string;
  status: 'pending' | 'done' | 'error';
  count?: number;
  sql?: string | null;
  timedOut?: boolean;
  error?: string;
}

const enc = encodeURIComponent;

export function DatabaseSearch({ database, tables }: { database: string; tables: string[] }) {
  const [term, setTerm] = useState('');
  const [mode, setMode] = useState<Mode>('any');
  const [column, setColumn] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set(tables));
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, { columns: string[]; rows: (string | null)[][]; more: boolean } | 'loading' | { error: string }>>({});
  const stop = useRef(false);
  const criteria = useRef({ term: '', mode: 'any' as Mode, column: '' });
  // What the shown results were searched for (the form may have changed since)
  const [searched, setSearched] = useState({ term: '', mode: 'any' as Mode });

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!term.trim()) return setProblem('Enter something to search for.');
    if (!selected.size) return setProblem('Choose at least one table.');
    setProblem(null);
    criteria.current = { term, mode, column };
    setSearched({ term, mode });
    const list = tables.filter((t) => selected.has(t));
    stop.current = false;
    setOpen({});
    setRunning(true);
    const results: Hit[] = list.map((table) => ({ table, status: 'pending' }));
    setHits([...results]);
    for (let i = 0; i < list.length; i++) {
      if (stop.current) break;
      const r = await searchTableAction({ database, table: list[i], criteria: criteria.current }).catch((err: Error) => ({ ok: false as const, error: err.message }));
      results[i] = r.ok
        ? { table: list[i], status: 'done', count: r.data.count, sql: r.data.sql, timedOut: r.data.timedOut }
        : { table: list[i], status: 'error', error: r.error };
      setHits([...results]);
      if (!r.ok && i === 0 && /regular expression|REGEXP|regexp/i.test(r.error)) break;
    }
    setRunning(false);
  }

  async function toggle(table: string) {
    if (open[table]) {
      setOpen((o) => {
        const n = { ...o };
        delete n[table];
        return n;
      });
      return;
    }
    setOpen((o) => ({ ...o, [table]: 'loading' }));
    const r = await searchRowsAction({ database, table, criteria: criteria.current });
    setOpen((o) => ({ ...o, [table]: r.ok ? r.data : { error: r.error } }));
  }

  const done = hits?.filter((h) => h.status === 'done') ?? [];
  const total = done.reduce((n, h) => n + (h.count ?? 0), 0);
  const matched = done.filter((h) => (h.count ?? 0) > 0);
  const shown = hits?.filter((h) => h.status !== 'done' || (h.count ?? 0) > 0 || h.timedOut) ?? [];
  const allChecked = selected.size === tables.length;

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title={
          <span className="inline-flex items-center gap-1.5">
            Search in database
            <HelpTip label="Database search" href="/help/databases#searching-a-database">
              Looks for the words in every column of the tables you choose (BLOB and spatial columns are skipped). Use{' '}
              <code>%</code> as a wildcard. Text columns follow their collation, so most searches ignore case.
            </HelpTip>
          </span>
        }
        icon={<Search className="h-4 w-4" aria-hidden />}
        className="max-w-4xl"
      >
        <form onSubmit={run} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center">
            <label htmlFor="ds-term" className="text-[13px] font-medium sm:text-right">Words or values to search for</label>
            <Input id="ds-term" value={term} onChange={(e) => setTerm(e.target.value)} className="h-8" autoComplete="off" />
            <span className="text-[13px] font-medium sm:pt-0.5 sm:text-right sm:self-start">Find</span>
            <div className="space-y-1">
              {MODES.map(([v, label]) => (
                <label key={v} className="flex items-center gap-2 text-[13px]">
                  <input type="radio" name="ds-mode" checked={mode === v} onChange={() => setMode(v)} className="h-4 w-4" />
                  {label}
                </label>
              ))}
            </div>
            <span className="text-[13px] font-medium sm:self-start sm:pt-1 sm:text-right">Inside tables</span>
            <div className="space-y-1.5">
              <div className="flex items-center gap-3 text-[13px]">
                <label className="flex items-center gap-1.5">
                  <Checkbox
                    checked={allChecked ? true : selected.size ? 'indeterminate' : false}
                    onCheckedChange={(v) => setSelected(v === true ? new Set(tables) : new Set())}
                    aria-label="Select all tables"
                  />
                  Select all
                </label>
                <span className="text-muted-foreground">{selected.size} of {tables.length} tables</span>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-md border p-2">
                <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                  {tables.map((t) => (
                    <label key={t} className="flex min-w-0 items-center gap-1.5 text-[13px]">
                      <Checkbox
                        checked={selected.has(t)}
                        onCheckedChange={(v) =>
                          setSelected((s) => {
                            const n = new Set(s);
                            if (v === true) n.add(t);
                            else n.delete(t);
                            return n;
                          })
                        }
                      />
                      <span className="truncate font-mono text-xs">{t}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <label htmlFor="ds-col" className="text-[13px] font-medium sm:text-right">Inside column</label>
            <Input id="ds-col" value={column} onChange={(e) => setColumn(e.target.value)} placeholder="any column" className="h-8 w-64 font-mono text-[13px]" autoComplete="off" />
          </div>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          <div className="flex justify-end gap-2">
            {running && (
              <Button type="button" variant="outline" onClick={() => (stop.current = true)}>
                <Square className="mr-1 h-3.5 w-3.5" aria-hidden /> Stop
              </Button>
            )}
            <Button type="submit" disabled={running}>
              {running ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <Search className="mr-1 h-4 w-4" aria-hidden />}
              Go
            </Button>
          </div>
        </form>
      </Panel>

      {hits && (
        <Panel
          title={
            <span>
              Search results for &quot;<i>{searched.term}</i>&quot; ({MODES.find(([v]) => v === searched.mode)?.[1]})
            </span>
          }
          bodyClassName="p-0"
          footer={
            <p className="text-[13px]" data-testid="search-total">
              {running ? `Searching… ${done.length} of ${hits.length} tables` : `Total: ${total.toLocaleString()} match${total === 1 ? '' : 'es'} in ${matched.length} table${matched.length === 1 ? '' : 's'}`}
            </p>
          }
        >
          {shown.length === 0 && !running ? (
            <p className="p-3 text-sm text-muted-foreground">No matches.</p>
          ) : (
            <ul className="divide-y">
              {shown.map((h) => {
                const rows = open[h.table];
                return (
                  <li key={h.table} className="px-3 py-1.5 text-[13px]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {h.status === 'pending' && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden />}
                      <span className="min-w-0 flex-1">
                        {h.status === 'pending' && <>Searching <span className="font-mono">{h.table}</span>…</>}
                        {h.status === 'error' && <span className="text-destructive"><span className="font-mono">{h.table}</span>: {h.error}</span>}
                        {h.status === 'done' &&
                          (h.timedOut ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              <span className="font-mono">{h.table}</span>: stopped after 30 s (table too large to scan); open the query in the SQL tab to run it without the limit.
                            </span>
                          ) : (
                            <>
                              <b>{(h.count ?? 0).toLocaleString()}</b> match{h.count === 1 ? '' : 'es'} in <span className="font-mono">{h.table}</span>
                            </>
                          ))}
                      </span>
                      {h.status === 'done' && (
                        <span className="inline-flex items-center gap-3 text-xs">
                          {!h.timedOut && (
                            <button type="button" className="inline-flex items-center gap-1 text-link hover:underline" onClick={() => toggle(h.table)} aria-expanded={!!rows} aria-label={`Show matches in ${h.table}`}>
                              {rows ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />} Show
                            </button>
                          )}
                          {h.sql && (
                            <Link className="inline-flex items-center gap-1 text-link hover:underline" href={`/db/${enc(database)}/tables/${enc(h.table)}/sql?sql=${enc(`${h.sql};`)}`}>
                              <SquareTerminal className="h-3.5 w-3.5" aria-hidden /> Open in SQL
                            </Link>
                          )}
                        </span>
                      )}
                    </div>
                    {rows && (
                      <div className="mt-2">
                        {rows === 'loading' && <p className="text-muted-foreground"><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" aria-hidden />Loading…</p>}
                        {typeof rows === 'object' && 'error' in rows && <p className="text-destructive">{rows.error}</p>}
                        {typeof rows === 'object' && 'rows' in rows && (
                          <div className="max-h-96 overflow-auto rounded-md border">
                            <table className="pma-table min-w-0">
                              <thead>
                                <tr>{rows.columns.map((c) => <th key={c}>{c}</th>)}</tr>
                              </thead>
                              <tbody>
                                {rows.rows.map((r, i) => (
                                  <tr key={i}>
                                    {r.map((v, j) => (
                                      <td key={j} className={cn('max-w-72 truncate font-mono text-xs', v === null && 'italic text-muted-foreground')}>{v ?? 'NULL'}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            {rows.more && <p className="border-t px-2 py-1 text-xs text-muted-foreground">Showing the first 100 matches. Use Open in SQL to see all of them.</p>}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      )}
    </div>
  );
}
