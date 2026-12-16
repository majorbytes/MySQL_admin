'use client';
import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Sparkles, Square, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { HelpTip } from '@/components/help/help-tip';
import { formatInt } from '@/lib/explorer/format';
import { COMMON_TYPES } from '@/lib/schema/column-form';
import { CreateTableSchema, createTableSql, type CreateTableInput } from '@/lib/schema/create-table';
import { isStringType } from '@/lib/schema/ddl';
import type { Delimiter, NullMarker } from '@/lib/transfer/csv';
import { formatBytesShort } from '@/lib/transfer/client';
import { tableNameFromFile, type DateOrder, type Inference, type InferredColumn, type ValueTransform } from '@/lib/transfer/infer';
import { uploadFile } from '@/hooks/use-import';
import { cn } from '@/lib/utils';

type Key = '' | 'PRIMARY' | 'UNIQUE' | 'INDEX';
interface Row {
  include: boolean;
  name: string;
  type: string;
  nullable: boolean;
  key: Key;
  order: DateOrder;
  inferred: InferredColumn;
}

export interface NewTableRun {
  table: string;
  create: CreateTableInput;
  mapping: (string | null)[];
  transforms: (ValueTransform | null)[];
  dropOnFailure: boolean;
  uploadId: string | undefined;
}

type Analysis =
  | { phase: 'idle' }
  | { phase: 'uploading'; uploaded: number }
  | { phase: 'analyzing'; bytesRead: number; rows: number }
  | { phase: 'error'; message: string; line?: number }
  | { phase: 'done'; key: string };

const SAMPLE_ROWS = 10_000;
const inputCls = 'h-8 px-2 font-mono text-xs';

/** Value conversion for a column, following the type the user ended up with. */
function transformFor(r: Row, emptyTextNull: boolean): ValueTransform {
  const t = r.type.trim().toLowerCase();
  const inf = r.inferred.transform;
  if (/^(date|datetime|timestamp)\b/.test(t) && inf.kind === 'date') return { kind: 'date', order: r.order };
  if (/^time\b/.test(t) && inf.kind === 'time') return { kind: 'time' };
  if (/^(tinyint\(1\)|bool\b|boolean\b)/.test(t) && inf.kind === 'bool') return { kind: 'bool' };
  if (isStringType(t)) return emptyTextNull && r.nullable ? { kind: 'emptyNull' } : { kind: 'none' };
  return { kind: 'emptyNull' };
}

export function NewTableDesigner({
  database,
  file,
  delimiter,
  hasHeader,
  nullMarker,
  existingTables,
  busy,
  onRun,
}: {
  database: string;
  file: File;
  delimiter: Delimiter;
  hasHeader: boolean;
  nullMarker: NullMarker;
  existingTables: string[];
  busy: boolean;
  onRun: (r: NewTableRun) => void;
}) {
  const [name, setName] = useState(() => tableNameFromFile(file.name));
  const [whole, setWhole] = useState(true);
  const [analysis, setAnalysis] = useState<Analysis>({ phase: 'idle' });
  const [inference, setInference] = useState<Inference | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [addId, setAddId] = useState(false);
  const [emptyTextNull, setEmptyTextNull] = useState(true);
  const [dropOnFailure, setDropOnFailure] = useState(true);
  const uploadRef = useRef<{ file: File; id: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const settingsKey = `${delimiter}|${hasHeader}|${nullMarker}|${whole}`;
  const stale = analysis.phase === 'done' && analysis.key !== settingsKey;
  const working = analysis.phase === 'uploading' || analysis.phase === 'analyzing';

  const analyze = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      let id = uploadRef.current?.file === file ? uploadRef.current.id : null;
      if (!id) {
        setAnalysis({ phase: 'uploading', uploaded: 0 });
        id = await uploadFile(file, (uploaded) => setAnalysis({ phase: 'uploading', uploaded }), (x) => (xhrRef.current = x));
        uploadRef.current = { file, id };
      }
      setAnalysis({ phase: 'analyzing', bytesRead: 0, rows: 0 });
      const res = await fetch('/api/import/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ uploadId: id, delimiter, hasHeader, nullMarker, sampleRows: whole ? null : SAMPLE_ROWS }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status === 404) uploadRef.current = null; // expired: upload again next time
        throw new Error(body.error ?? `Analysis failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === 'progress') setAnalysis({ phase: 'analyzing', bytesRead: e.bytesRead, rows: e.rows });
          else if (e.type === 'error') {
            setAnalysis({ phase: 'error', message: e.message, line: e.line });
            return;
          } else if (e.type === 'result') {
            const inf = e.inference as Inference;
            setInference(inf);
            setAddId(inf.addId);
            setRows(
              inf.columns.map((c) => ({
                include: true,
                name: c.name,
                type: c.type,
                nullable: c.nullable,
                key: c.key,
                order: c.transform.kind === 'date' ? c.transform.order : 'YMD',
                inferred: c,
              })),
            );
            setAnalysis({ phase: 'done', key: settingsKey });
            return;
          }
        }
      }
      throw new Error('The connection to the server was lost during the analysis.');
    } catch (err) {
      if ((err as Error).name === 'AbortError') setAnalysis({ phase: 'idle' });
      else setAnalysis({ phase: 'error', message: (err as Error).message });
    } finally {
      abortRef.current = null;
      xhrRef.current = null;
    }
  };

  const stop = () => {
    xhrRef.current?.abort();
    abortRef.current?.abort();
  };

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  // Build the CREATE TABLE from the grid (validated with the same schema as Database › New table)
  const plan = useMemo(() => {
    if (!inference) return null;
    const included = rows.filter((r) => r.include);
    const idName = rows.some((r) => r.include && r.name === 'id') ? '_id' : 'id';
    const big = inference.rows > 2_000_000_000;
    const columns = [
      ...(addId
        ? [{ name: idName, type: big ? 'BIGINT UNSIGNED' : 'INT UNSIGNED', nullable: false, defaultKind: 'none' as const, defaultValue: '', autoIncrement: true, onUpdate: null, collation: null, comment: '' }]
        : []),
      ...included.map((r) => ({
        name: r.name.trim(),
        type: r.type.trim(),
        nullable: r.nullable,
        defaultKind: r.nullable ? ('null' as const) : ('none' as const),
        defaultValue: '',
        autoIncrement: false,
        onUpdate: null,
        collation: null,
        comment: '',
      })),
    ];
    const indexes = [
      ...(addId ? [{ kind: 'PRIMARY' as const, column: idName }] : []),
      ...included.filter((r) => r.key).map((r) => ({ kind: r.key as Exclude<Key, ''>, column: r.name.trim() })),
    ];
    const def: CreateTableInput = { database, name: name.trim(), columns, indexes, engine: null, collation: null, comment: '' };
    const parsed = CreateTableSchema.safeParse(def);
    const errors: string[] = [];
    if (!name.trim()) errors.push('Enter a table name.');
    else if (existingTables.some((t) => t.toLowerCase() === name.trim().toLowerCase())) errors.push(`A table named ${name.trim()} already exists.`);
    if (!included.length) errors.push('Include at least one column.');
    if (!parsed.success) for (const issue of parsed.error.issues) errors.push(issue.message);
    const multiPk = indexes.filter((i) => i.kind === 'PRIMARY');
    for (const r of included) {
      if (r.key === 'PRIMARY' && r.nullable) errors.push(`Primary key column ${r.name} can't allow NULL.`);
    }
    return {
      def,
      sql: parsed.success ? createTableSql(parsed.data) : null,
      errors: [...new Set(errors)],
      pkRepeats: multiPk.length === 1 && included.some((r) => r.key === 'PRIMARY' && r.inferred.stats.unique === false),
    };
  }, [inference, rows, addId, name, database, existingTables]);

  const create = () => {
    if (!plan || !plan.sql || plan.errors.length) return;
    const mapping = rows.map((r) => (r.include ? r.name.trim() : null));
    const transforms = rows.map((r) => (r.include ? transformFor(r, emptyTextNull) : null));
    const id = uploadRef.current?.file === file ? uploadRef.current.id : undefined;
    uploadRef.current = null; // the import consumes the upload
    onRun({ table: name.trim(), create: plan.def, mapping, transforms, dropOnFailure, uploadId: id });
  };

  return (
    <div className="space-y-4" data-testid="new-table-designer">
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="nt-name" className="text-xs text-muted-foreground">New table name</Label>
          <Input id="nt-name" value={name} onChange={(e) => setName(e.target.value)} className="h-9 w-64 font-mono" maxLength={64} disabled={busy || working} />
        </div>
        <fieldset className="space-y-1.5" disabled={busy || working}>
          <legend className="mb-1.5 text-xs text-muted-foreground">Analyze</legend>
          <div className="flex h-9 items-center gap-4 text-sm">
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="nt-sample" checked={whole} onChange={() => setWhole(true)} /> The whole file
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="nt-sample" checked={!whole} onChange={() => setWhole(false)} /> First {formatInt(SAMPLE_ROWS)} rows (faster)
            </label>
          </div>
        </fieldset>
        {working ? (
          <Button variant="outline" onClick={stop}>
            <Square className="mr-1 h-4 w-4" aria-hidden /> Stop
          </Button>
        ) : (
          <Button variant={analysis.phase === 'done' && !stale ? 'outline' : 'default'} onClick={() => void analyze()} disabled={busy}>
            <Sparkles className="mr-1 h-4 w-4" aria-hidden /> {analysis.phase === 'done' ? 'Analyze again' : 'Analyze file'}
          </Button>
        )}
        <HelpTip label="Help: Create a table from a file" href="/help/import-export#creating-a-table-from-a-csv-file">
          Reads the file and suggests a column for each field: the narrowest type that fits every value, whether it needs
          NULL, and a primary key. Check and change anything before the table is created.
        </HelpTip>
      </div>

      {working && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {analysis.phase === 'uploading'
            ? `Uploading ${formatBytesShort(analysis.uploaded)} of ${formatBytesShort(file.size)}…`
            : `Reading ${formatBytesShort(analysis.bytesRead)} of ${formatBytesShort(file.size)} · ${formatInt(analysis.rows)} rows…`}
        </p>
      )}
      {analysis.phase === 'error' && (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {analysis.line ? `Line ${formatInt(analysis.line)}: ` : ''}
          {analysis.message}
        </p>
      )}
      {stale && (
        <p className="flex items-center gap-1.5 text-sm text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4" aria-hidden /> The delimiter, header or NULL settings changed. Analyze again before creating the table.
        </p>
      )}

      {inference && plan && (
        <>
          <p className="text-sm text-muted-foreground" data-testid="nt-summary">
            {formatInt(inference.rows)} rows {inference.sampled ? `(first ${formatInt(SAMPLE_ROWS)} only: types may not fit later rows)` : 'analyzed'} ·{' '}
            {inference.columns.length} columns
          </p>
          <div className="overflow-auto rounded-md border">
            <table className="w-max min-w-full text-sm" data-testid="nt-grid">
              <thead>
                <tr className="bg-muted text-left text-xs text-muted-foreground">
                  <th className="px-2 py-2 font-medium">Use</th>
                  <th className="px-2 py-2 font-medium">CSV column</th>
                  <th className="px-2 py-2 font-medium">Column name</th>
                  <th className="px-2 py-2 font-medium">Type</th>
                  <th className="px-2 py-2 font-medium">NULL</th>
                  <th className="px-2 py-2 font-medium">Key</th>
                  <th className="px-2 py-2 font-medium">What the values look like</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const s = r.inferred.stats;
                  return (
                    <tr key={i} className={cn('border-t align-top', !r.include && 'opacity-50')}>
                      <td className="px-2 py-1.5">
                        <Checkbox checked={r.include} onCheckedChange={(v) => setRow(i, { include: v === true })} aria-label={`Use CSV column ${r.inferred.header}`} />
                      </td>
                      <td className="max-w-[12rem] truncate px-2 py-2 font-mono text-xs" title={r.inferred.header}>{r.inferred.header}</td>
                      <td className="px-2 py-1">
                        <Input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} className={cn(inputCls, 'w-40')} maxLength={64} aria-label={`Column name ${i + 1}`} disabled={!r.include} />
                      </td>
                      <td className="px-2 py-1">
                        <Input list="nt-types" value={r.type} onChange={(e) => setRow(i, { type: e.target.value })} className={cn(inputCls, 'w-36')} aria-label={`Type ${i + 1}`} disabled={!r.include} />
                        {r.inferred.ambiguousDate && /^(date|datetime|timestamp)/i.test(r.type.trim()) && (
                          <select
                            aria-label={`Date order ${i + 1}`}
                            value={r.order}
                            onChange={(e) => setRow(i, { order: e.target.value as DateOrder })}
                            className="mt-1 h-7 w-40 rounded-md border border-amber-500 bg-background px-1 text-xs"
                          >
                            <option value="MDY">MM/DD/YYYY (US)</option>
                            <option value="DMY">DD/MM/YYYY</option>
                          </select>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <Checkbox checked={r.nullable} onCheckedChange={(v) => setRow(i, { nullable: v === true })} aria-label={`Allow NULL ${i + 1}`} disabled={!r.include} />
                      </td>
                      <td className="px-2 py-1">
                        <select
                          aria-label={`Key ${i + 1}`}
                          value={r.key}
                          disabled={!r.include}
                          onChange={(e) => {
                            const key = e.target.value as Key;
                            setRow(i, { key, ...(key === 'PRIMARY' ? { nullable: false } : {}) });
                            if (key === 'PRIMARY') setAddId(false);
                          }}
                          className="h-8 rounded-md border bg-background px-1 text-xs"
                        >
                          <option value="">—</option>
                          <option value="PRIMARY">PRIMARY</option>
                          <option value="UNIQUE">UNIQUE</option>
                          <option value="INDEX">INDEX</option>
                        </select>
                      </td>
                      <td className="min-w-[16rem] max-w-[24rem] px-2 py-2 text-xs whitespace-normal text-muted-foreground">
                        <span className="text-foreground">{r.inferred.kind}</span>
                        {' · '}
                        {formatInt(s.values)} values{s.empty ? `, ${formatInt(s.empty)} empty` : ''}
                        {s.min !== null && s.max !== null && s.min !== s.max ? ` · ${s.min} … ${s.max}` : ''}
                        {s.unique === true && s.values > 1 ? ' · no repeats' : ''}
                        {r.inferred.type.startsWith('VARCHAR') || r.inferred.type.endsWith('TEXT') ? ` · longest ${formatInt(s.maxLength)}` : ''}
                        {s.examples.length > 0 && (
                           <span className="block truncate font-mono" title={s.examples.join('\n')}>
                            e.g. {s.examples.slice(0, 3).join(' · ')}
                          </span>
                        )}
                        {r.inferred.ambiguousDate && (
                          <span className="block text-amber-700 dark:text-amber-300">Every day is 12 or less: check whether these are month/day or day/month.</span>
                        )}
                        {r.key === 'PRIMARY' && s.unique === false && <span className="block text-destructive">Values repeat: this can&apos;t be the primary key.</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <datalist id="nt-types">
              {COMMON_TYPES.map((t) => (
                <option key={t} value={t.toUpperCase()} />
              ))}
            </datalist>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label className="inline-flex items-center gap-2">
              <Checkbox
                checked={addId}
                onCheckedChange={(v) => {
                  setAddId(v === true);
                  if (v === true) setRows((rs) => rs.map((r) => (r.key === 'PRIMARY' ? { ...r, key: 'UNIQUE' } : r)));
                }}
              />
              Add an <code className="font-mono">id</code> column (AUTO_INCREMENT primary key)
            </label>
            <label className="inline-flex items-center gap-2">
              <Checkbox checked={emptyTextNull} onCheckedChange={(v) => setEmptyTextNull(v === true)} />
              Empty cells in text columns become NULL
            </label>
            <label className="inline-flex items-center gap-2">
              <Checkbox checked={dropOnFailure} onCheckedChange={(v) => setDropOnFailure(v === true)} />
              Remove the new table if the import fails
            </label>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">SQL that will run first:</p>
            {plan.sql && <pre className="pma-sql whitespace-pre-wrap" data-testid="nt-sql">{plan.sql};</pre>}
            {plan.errors.map((e) => (
              <p key={e} className="text-xs text-destructive">{e}</p>
            ))}
            {plan.pkRepeats && <p className="text-xs text-destructive">The primary key column has repeated values; the import would stop at the first repeat.</p>}
          </div>

          <Button onClick={create} disabled={busy || working || stale || !plan.sql || plan.errors.length > 0}>
            <Table2 className="mr-1 h-4 w-4" aria-hidden /> Create table and import
          </Button>
        </>
      )}
    </div>
  );
}
