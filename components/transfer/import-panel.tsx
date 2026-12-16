'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileUp, Loader2, Square, X } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { formatInt } from '@/lib/explorer/format';
import type { ColumnInfo, TableSummary } from '@/lib/explorer/types';
import { CsvParser, detectDelimiter, type Delimiter, type NullMarker } from '@/lib/transfer/csv';
import { formatBytesShort } from '@/lib/transfer/client';
import { useImport } from '@/hooks/use-import';
import { HelpTip } from '@/components/help/help-tip';
import Link from 'next/link';
import { NewTableDesigner, type NewTableRun } from './new-table-designer';

interface Props {
  database: string;
  tables: TableSummary[];
  /** columns per table, for CSV mapping */
  columns: Record<string, Pick<ColumnInfo, 'name' | 'columnType' | 'generationExpression' | 'extra'>[]>;
  initialTable?: string;
}

const DELIM_LABELS: Record<Delimiter, string> = { ',': 'Comma', ';': 'Semicolon', '\t': 'Tab', '|': 'Pipe' };
const NULL_LABELS: Record<NullMarker, string> = { '\\N': '\\N (MySQL)', empty: 'Empty field', NULL: 'Text NULL', none: 'No NULLs' };
const SKIP = '__skip__';
const isCsvName = (n: string) => /\.(csv|tsv|txt)(\.gz)?$/i.test(n);

export function ImportPanel({ database, tables, columns, initialTable }: Props) {
  const baseTables = tables.filter((t) => t.kind === 'table');
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<'sql' | 'csv'>('sql');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // SQL options
  const [stopOnError, setStopOnError] = useState(true);
  // CSV options
  const [table, setTable] = useState(initialTable && baseTables.some((t) => t.name === initialTable) ? initialTable : baseTables[0]?.name ?? '');
  const [sample, setSample] = useState<string | null>(null);
  const [delimiter, setDelimiter] = useState<Delimiter>(',');
  const [hasHeader, setHasHeader] = useState(true);
  const [nullMarker, setNullMarker] = useState<NullMarker>('\\N');
  const [onDuplicate, setOnDuplicate] = useState<'error' | 'ignore' | 'replace'>('error');
  const [atomic, setAtomic] = useState(true);
  const [mapping, setMapping] = useState<(string | null)[]>([]);
  // CSV target: an existing table, or a new one designed from the file (database-level import only)
  const [target, setTarget] = useState<'existing' | 'new'>(initialTable || baseTables.length ? 'existing' : 'new');
  const allowNew = !initialTable;
  const isNew = allowNew && target === 'new';
  const [newTable, setNewTable] = useState<string | null>(null);

  const { state, start, cancel, reset } = useImport();
  const router = useRouter();
  const queryClient = useQueryClient();
  const busy = state.phase === 'uploading' || state.phase === 'importing';

  // Refresh table list / row data when an import finishes
  useEffect(() => {
    if (state.phase === 'done' || state.phase === 'failed' || state.phase === 'cancelled') {
      router.refresh();
      void queryClient.invalidateQueries({ queryKey: ['rows', database] });
    }
  }, [state.phase, router, queryClient, database]);

  const choose = async (f: File | undefined) => {
    if (!f || busy) return;
    reset();
    setFile(f);
    const csv = isCsvName(f.name) && !/\.gz$/i.test(f.name);
    setKind(csv ? 'csv' : 'sql');
    setSample(null);
    if (csv) {
      const text = await f.slice(0, 64 * 1024).text();
      setSample(text);
      setDelimiter(/\.tsv$/i.test(f.name) ? '\t' : detectDelimiter(text));
    }
  };

  // CSV preview (first rows of the sample; a partial last line is dropped)
  const preview = (() => {
    if (kind !== 'csv' || sample == null) return [] as (string | null)[][];
    try {
      const p = new CsvParser(delimiter, nullMarker);
      const rows = p.push(sample);
      if (file && file.size <= sample.length) rows.push(...p.end());
      return rows.slice(0, 6);
    } catch {
      return [];
    }
  })();
  const header = hasHeader ? preview[0] ?? [] : [];
  const width = Math.max(0, ...preview.map((r) => r.length));
  const samples = (hasHeader ? preview.slice(1) : preview).slice(0, 3);
  const tableCols = (columns[table] ?? []).filter((c) => !c.generationExpression && !/\b(VIRTUAL|STORED|PERSISTENT)\b/i.test(c.extra));

  // Default mapping: by header name (case-insensitive), else by position
  const mappingKey = `${table}|${delimiter}|${hasHeader}|${width}|${header.join('\u0001')}`;
  const [lastKey, setLastKey] = useState('');
  if (kind === 'csv' && mappingKey !== lastKey) {
    setLastKey(mappingKey);
    const byName = new Map(tableCols.map((c) => [c.name.toLowerCase(), c.name]));
    setMapping(
      Array.from({ length: width }, (_, i) =>
        hasHeader ? (byName.get(String(header[i] ?? '').trim().toLowerCase()) ?? null) : (tableCols[i]?.name ?? null),
      ),
    );
  }
  const mappedTargets = mapping.filter(Boolean) as string[];
  const duplicateTarget = new Set(mappedTargets).size !== mappedTargets.length;
  const csvReady = kind === 'csv' && !!table && width > 0 && mappedTargets.length > 0 && !duplicateTarget;

  const runNew = (r: NewTableRun) => {
    if (!file) return;
    setNewTable(r.table);
    void start(
      file,
      {
        kind: 'csv', database, table: r.table, delimiter, hasHeader, nullMarker, mapping: r.mapping, onDuplicate, atomic,
        create: r.create, transforms: r.transforms, dropOnFailure: r.dropOnFailure,
      },
      r.uploadId,
    );
  };

  const run = () => {
    if (!file) return;
    if (kind === 'sql') void start(file, { kind: 'sql', database, stopOnError });
    else if (csvReady) void start(file, { kind: 'csv', database, table, delimiter, hasHeader, nullMarker, mapping, onDuplicate, atomic });
  };

  const pct = state.phase === 'uploading'
    ? (state.uploaded / Math.max(1, state.fileSize)) * 100
    : (state.bytesRead / Math.max(1, state.fileSize)) * 100;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import</CardTitle>
        <CardDescription>
          <span className="font-mono">.sql</span> / <span className="font-mono">.sql.gz</span> dumps (including mysqldump
          files) run statement by statement in <span className="font-mono">{database}</span>.{' '}
          <span className="font-mono">.csv</span> / <span className="font-mono">.tsv</span> files load into a table you choose, or into a new table designed from the file.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div
          role="button"
          tabIndex={0}
          aria-label="Choose a file to import"
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void choose(e.dataTransfer.files[0]);
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-6 text-sm text-muted-foreground transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            dragging && 'border-primary bg-accent/40',
            busy && 'pointer-events-none opacity-60',
          )}
        >
          <FileUp className="h-6 w-6" aria-hidden />
          {file ? (
            <span>
              <span className="font-mono text-foreground">{file.name}</span> · {formatBytesShort(file.size)} ·{' '}
              {kind === 'sql' ? 'SQL' : 'CSV'}
            </span>
          ) : (
            <span>Drop a file here or click to choose</span>
          )}
          <input
            ref={inputRef}
            type="file"
            accept=".sql,.gz,.csv,.tsv,.txt"
            className="sr-only"
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {file && kind === 'sql' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox id="im-stop" checked={stopOnError} onCheckedChange={(v) => setStopOnError(v === true)} disabled={busy} />
              <Label htmlFor="im-stop" className="font-normal">Stop at the first error</Label>
            </div>
            <p className="flex items-start gap-2 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              Every statement in the file runs with your MySQL privileges, including DROP TABLE lines in dumps. Statements
              aren&apos;t wrapped in a transaction (DDL commits implicitly), so a failed import may be partly applied.
            </p>
          </div>
        )}

        {file && kind === 'csv' && (
          <div className="space-y-4">
            {allowNew && (
              <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" disabled={busy}>
                <legend className="sr-only">Import into</legend>
                <label className="inline-flex items-center gap-1.5">
                  <input type="radio" name="im-target" checked={target === 'existing'} onChange={() => setTarget('existing')} disabled={!baseTables.length} />
                  An existing table
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="radio" name="im-target" checked={target === 'new'} onChange={() => setTarget('new')} />
                  A new table designed from this file
                </label>
              </fieldset>
            )}
            <div className="flex flex-wrap items-end gap-4">
              {!isNew && (
                <Pick label="Into table" id="im-table" value={table} onChange={setTable} disabled={busy}
                  options={baseTables.map((t) => [t.name, t.name])} className="w-56" />
              )}
              <Pick label="Delimiter" id="im-delim" value={delimiter} onChange={(v) => setDelimiter(v as Delimiter)} disabled={busy}
                options={Object.entries(DELIM_LABELS)} className="w-32" />
              <Pick label="NULL is written as" id="im-null" value={nullMarker} onChange={(v) => setNullMarker(v as NullMarker)} disabled={busy}
                options={Object.entries(NULL_LABELS)} className="w-36" />
              <Pick label="Duplicate keys" id="im-dup" value={onDuplicate} onChange={(v) => setOnDuplicate(v as typeof onDuplicate)} disabled={busy}
                options={[['error', 'Stop with error'], ['ignore', 'Skip row (IGNORE)'], ['replace', 'Overwrite (REPLACE)']]} className="w-44" />
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <div className="flex items-center gap-2">
                <Checkbox id="im-header" checked={hasHeader} onCheckedChange={(v) => setHasHeader(v === true)} disabled={busy} />
                <Label htmlFor="im-header" className="font-normal">First row is a header</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="im-atomic" checked={atomic} onCheckedChange={(v) => setAtomic(v === true)} disabled={busy} />
                <Label htmlFor="im-atomic" className="font-normal">All or nothing (roll back on any error)</Label>
                <HelpTip label="All or nothing" href="/help/import-export#importing-files">
                  Runs the whole import in one transaction. If any row fails, everything is rolled back, so the table is
                  never left half-loaded.
                </HelpTip>
              </div>
            </div>

            {isNew ? (
              <NewTableDesigner
                key={`${file.name}|${file.size}|${file.lastModified}`}
                database={database}
                file={file}
                delimiter={delimiter}
                hasHeader={hasHeader}
                nullMarker={nullMarker}
                existingTables={tables.map((t) => t.name)}
                busy={busy}
                onRun={runNew}
              />
            ) : width === 0 ? (
              <p className="text-sm text-muted-foreground">Couldn&apos;t read any rows from the start of this file.</p>
            ) : (
              <div className="overflow-auto rounded-md border">
                <table className="w-max min-w-full text-sm">
                  <thead>
                    <tr className="bg-muted text-left">
                      <th scope="col" className="px-3 py-2 text-xs font-medium text-muted-foreground">CSV column</th>
                      {Array.from({ length: width }, (_, i) => (
                        <th key={i} scope="col" className="px-3 py-2 font-mono text-xs font-medium">
                          {hasHeader ? (header[i] ?? `#${i + 1}`) : `#${i + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t">
                      <th scope="row" className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">→ Table column</th>
                      {Array.from({ length: width }, (_, i) => (
                        <td key={i} className="px-2 py-1.5">
                          <Select
                            value={mapping[i] ?? SKIP}
                            onValueChange={(v) => setMapping((m) => m.map((x, j) => (j === i ? (v === SKIP ? null : v) : x)))}
                            disabled={busy}
                          >
                            <SelectTrigger className={cn('h-8 w-40 font-mono text-xs', !mapping[i] && 'text-muted-foreground')} aria-label={`Target for CSV column ${i + 1}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={SKIP}>— skip —</SelectItem>
                              {tableCols.map((c) => (
                                <SelectItem key={c.name} value={c.name} className="font-mono text-xs">{c.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>
                      ))}
                    </tr>
                    {samples.map((r, ri) => (
                      <tr key={ri} className="border-t text-muted-foreground">
                        <th scope="row" className="px-3 py-1.5 text-left text-xs font-normal">sample {ri + 1}</th>
                        {Array.from({ length: width }, (_, i) => (
                          <td key={i} className="max-w-[12rem] truncate px-3 py-1.5 font-mono text-xs">
                            {r[i] === null ? <span className="italic">NULL</span> : r[i]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!isNew && duplicateTarget && <p className="text-xs text-destructive">Two CSV columns point at the same table column.</p>}
            {!isNew && width > 0 && mappedTargets.length === 0 && <p className="text-xs text-destructive">Map at least one column.</p>}
          </div>
        )}

        {file && (
          <div className="flex flex-wrap items-center gap-3">
            {busy ? (
              <Button variant="destructive" onClick={() => void cancel()}>
                <Square className="mr-1 h-4 w-4" aria-hidden /> Cancel
              </Button>
            ) : kind === 'csv' && isNew ? null : (
              <Button onClick={run} disabled={kind === 'csv' ? !csvReady : false}>
                <FileUp className="mr-1 h-4 w-4" aria-hidden /> Import {kind === 'csv' ? `into ${table}` : 'SQL'}
              </Button>
            )}
            {!busy && (
              <Button variant="ghost" onClick={() => { setFile(null); reset(); }} aria-label="Clear file">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        )}

        {state.phase !== 'idle' && (
          <div className="space-y-3" aria-live="polite">
            {busy && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    {state.phase === 'uploading'
                      ? `Uploading ${formatBytesShort(state.uploaded)} of ${formatBytesShort(state.fileSize)}`
                      : kind === 'sql'
                        ? `${formatInt(state.statements)} statements · ${formatInt(state.rows)} rows affected`
                        : `${formatInt(state.rows)} rows imported`}
                  </span>
                  <span className="tabular-nums">{Math.min(100, pct).toFixed(0)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
              </div>
            )}

            {state.phase === 'done' && (
              <div role="status" className="flex items-start gap-2 rounded-md border border-emerald-600/30 bg-emerald-500/10 p-3 text-sm">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                <span>
                  Imported in {((state.elapsedMs ?? 0) / 1000).toFixed(1)} s:{' '}
                  {kind === 'sql'
                    ? `${formatInt(state.statements)} statements, ${formatInt(state.rows)} rows affected`
                    : `${formatInt(state.rows)} rows`}
                  {state.errorCount > 0 && `, ${formatInt(state.errorCount)} statement(s) failed (see below)`}.
                  {state.created && (
                    <>
                      {' '}Created table{' '}
                      <Link className="pma-link font-mono" href={`/db/${encodeURIComponent(database)}/tables/${encodeURIComponent(state.created)}`}>
                        {state.created}
                      </Link>
                      .
                    </>
                  )}
                </span>
              </div>
            )}
            {state.phase === 'cancelled' && (
              <p className="text-sm text-muted-foreground">
                Import cancelled{state.rolledBack ? '. Nothing was changed (rolled back).' : `: ${formatInt(state.rows)} rows had already been written.`}
              </p>
            )}
            {state.phase === 'failed' && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  {state.fatal ??
                    (state.dropped
                      ? `Import failed, so the new table ${newTable ?? ''} was removed again. Fix the problem below and try again.`
                      : state.rolledBack
                      ? 'Import failed and was rolled back. The table is unchanged.'
                      : `Import stopped at an error after ${formatInt(kind === 'sql' ? state.statements : state.rows)} ${kind === 'sql' ? 'statements' : 'rows'}.`)}
                </AlertDescription>
              </Alert>
            )}
            {state.errors.length > 0 && (
              <ul className="max-h-64 space-y-2 overflow-auto rounded-md border p-3 text-xs">
                {state.errors.map((e, i) => (
                  <li key={i} className="space-y-1">
                    <p className="font-mono text-destructive">
                      {e.line ? <span className="text-muted-foreground">line {formatInt(e.line)}: </span> : null}
                      {e.message}
                    </p>
                    {e.sql && <pre className="overflow-x-auto whitespace-pre-wrap text-muted-foreground">{e.sql}</pre>}
                  </li>
                ))}
                {state.errorCount > state.errors.length && (
                  <li className="text-muted-foreground">…and {formatInt(state.errorCount - state.errors.length)} more</li>
                )}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Pick({ label, id, value, onChange, options, disabled, className }: {
  label: string; id: string; value: string; onChange: (v: string) => void; options: [string, string][]; disabled?: boolean; className?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className={cn('h-9', className)}><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
