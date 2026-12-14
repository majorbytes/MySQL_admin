'use client';
import { useState } from 'react';
import { Download, Filter as FilterIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Panel } from '@/components/pma/panel';
import { DELIMITERS, NULL_MARKERS, type Delimiter, type NullMarker } from '@/lib/transfer/csv';
import { exportUrl } from '@/lib/transfer/client';
import type { Filter } from '@/lib/explorer/types';

const DELIM_LABELS: Record<Delimiter, string> = { ',': 'Comma (,)', ';': 'Semicolon (;)', '\t': 'Tab', '|': 'Pipe (|)' };
const NULL_LABELS: Record<NullMarker, string> = { '\\N': '\\N (MySQL)', empty: 'Empty field', NULL: 'NULL', none: 'Empty (no marker)' };
const cell = 'h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Table Export tab: format choice (SQL / CSV) with its options, optionally limited to the Browse filters. */
export function TableExportPanel({ database, table, isView, filters }: { database: string; table: string; isView: boolean; filters: Filter[] }) {
  const [format, setFormat] = useState<'sql' | 'csv' | 'json' | 'xlsx'>('sql');
  const [useFilters, setUseFilters] = useState(filters.length > 0);
  const [structure, setStructure] = useState(true);
  const [data, setData] = useState(!isView);
  const [dropTable, setDropTable] = useState(true);
  const [triggers, setTriggers] = useState(true);
  const [gzip, setGzip] = useState(false);
  const [delimiter, setDelimiter] = useState<Delimiter>(',');
  const [nullAs, setNullAs] = useState<NullMarker>('\\N');
  const [bom, setBom] = useState(false);
  const active = useFilters ? filters : [];

  // Filtered SQL exports carry data only: a CREATE TABLE next to a partial data set is a trap on restore
  const sqlStructure = structure && !active.length;
  const href =
    format === 'csv'
      ? exportUrl({ database, tables: [table], format: 'csv', delimiter, nullAs, bom, filters: active, gzip })
      : format === 'json' || format === 'xlsx'
        ? exportUrl({ database, tables: [table], format, filters: active, gzip: format === 'json' && gzip })
        : exportUrl({ database, tables: [table], format: 'sql', structure: sqlStructure, data: data && !isView, dropTable, triggers: sqlStructure && triggers && !isView, gzip, filters: active });
  const disabled = format === 'sql' && !sqlStructure && !(data && !isView);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Panel title="Format">
        <div className="flex gap-6 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="fmt" checked={format === 'sql'} onChange={() => setFormat('sql')} /> SQL</label>
          <label className="flex items-center gap-2"><input type="radio" name="fmt" checked={format === 'csv'} onChange={() => setFormat('csv')} /> CSV</label>
          <label className="flex items-center gap-2"><input type="radio" name="fmt" checked={format === 'json'} onChange={() => setFormat('json')} /> JSON</label>
          <label className="flex items-center gap-2"><input type="radio" name="fmt" checked={format === 'xlsx'} onChange={() => setFormat('xlsx')} /> Excel (.xlsx)</label>
        </div>
      </Panel>

      {filters.length > 0 && (
        <Panel title="Rows" icon={<FilterIcon className="h-4 w-4" aria-hidden />}>
          <div className="flex items-center gap-2 text-sm">
            <Checkbox id="xf" checked={useFilters} onCheckedChange={(v) => setUseFilters(v === true)} />
            <Label htmlFor="xf" className="font-normal">
              Only rows matching the {filters.length} active Browse filter{filters.length === 1 ? '' : 's'}
            </Label>
          </div>
        </Panel>
      )}

      <Panel title="Format-specific options">
        {format === 'sql' ? (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <Opt id="xs" label="Structure (CREATE TABLE)" checked={sqlStructure} onChange={setStructure} disabled={active.length > 0} />
            <Opt id="xd" label="Data (INSERT)" checked={data && !isView} onChange={setData} disabled={isView} />
            <Opt id="xdrop" label="Add DROP TABLE IF EXISTS" checked={dropTable && sqlStructure} onChange={setDropTable} disabled={!sqlStructure} />
            {!isView && <Opt id="xtrg" label="Triggers" checked={triggers && sqlStructure} onChange={setTriggers} disabled={!sqlStructure} />}
            <Opt id="xgz" label="Compress (.gz)" checked={gzip} onChange={setGzip} />
            {active.length > 0 && <p className="text-xs text-muted-foreground sm:col-span-2">Filtered exports contain data only.</p>}
          </div>
        ) : format === 'json' ? (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <p className="text-xs text-muted-foreground sm:col-span-2">
              An array of row objects. Numbers stay numbers, DECIMAL values are strings so no digit is lost, JSON columns are
              embedded as JSON, binary values are 0x… hex.
            </p>
            <Opt id="xgz3" label="Compress (.gz)" checked={gzip} onChange={setGzip} />
          </div>
        ) : format === 'xlsx' ? (
          <p className="text-xs text-muted-foreground">
            One sheet with a bold, frozen header row. Dates become real Excel dates; numbers longer than 15 digits stay text so
            Excel doesn&apos;t round them. Over 1,048,576 rows continue on a second sheet.
          </p>
        ) : (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <label className="flex items-center justify-between gap-3">
              Columns separated with
              <select value={delimiter} onChange={(e) => setDelimiter(e.target.value as Delimiter)} className={cell}>
                {DELIMITERS.map((d) => <option key={d} value={d}>{DELIM_LABELS[d]}</option>)}
              </select>
            </label>
            <label className="flex items-center justify-between gap-3">
              Replace NULL with
              <select value={nullAs} onChange={(e) => setNullAs(e.target.value as NullMarker)} className={cell}>
                {NULL_MARKERS.map((n) => <option key={n} value={n}>{NULL_LABELS[n]}</option>)}
              </select>
            </label>
            <Opt id="xbom" label="Add BOM (for Excel)" checked={bom} onChange={setBom} />
            <Opt id="xgz2" label="Compress (.gz)" checked={gzip} onChange={setGzip} />
          </div>
        )}
      </Panel>

      <div className="flex justify-end border-t pt-3">
        <Button asChild disabled={disabled} aria-disabled={disabled}>
          <a href={disabled ? undefined : href} download>
            <Download className="mr-1 h-4 w-4" aria-hidden /> Export
          </a>
        </Button>
      </div>
    </div>
  );
}

function Opt({ id, label, checked, onChange, disabled }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} disabled={disabled} />
      <Label htmlFor={id} className="font-normal">{label}</Label>
    </div>
  );
}
