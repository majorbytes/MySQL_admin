'use client';
import { useMemo, useState } from 'react';
import { Download, Eye, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { formatBytes, formatCount } from '@/lib/explorer/format';
import type { TableSummary } from '@/lib/explorer/types';
import { exportUrl } from '@/lib/transfer/client';

export function ExportPanel({ database, tables, initialSelected }: { database: string; tables: TableSummary[]; initialSelected?: string[] }) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initialSelected?.length ? tables.map((t) => t.name).filter((n) => initialSelected.includes(n)) : tables.map((t) => t.name)),
  );
  const [structure, setStructure] = useState(true);
  const [data, setData] = useState(true);
  const [dropTable, setDropTable] = useState(true);
  const [triggers, setTriggers] = useState(true);
  const [routines, setRoutines] = useState(true);
  const [events, setEvents] = useState(true);
  const [gzip, setGzip] = useState(true);
  const [format, setFormat] = useState<'sql' | 'json' | 'xlsx'>('sql');

  const all = selected.size === tables.length;
  const size = useMemo(
    () => tables.filter((t) => selected.has(t.name)).reduce((n, t) => n + (t.dataBytes ?? 0), 0),
    [tables, selected],
  );
  const toggle = (name: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });

  const sql = format === 'sql';
  const href = exportUrl({
    database,
    format,
    tables: all ? undefined : [...selected],
    structure,
    data,
    dropTable,
    triggers: structure && triggers,
    routines: structure && routines,
    events: structure && events,
    gzip: format !== 'xlsx' && gzip,
  });
  const disabled = selected.size === 0 || (sql && !structure && !data);
  const ext = format === 'xlsx' ? '.xlsx' : `.${format}${gzip ? '.gz' : ''}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Export database</CardTitle>
        <CardDescription>
          <span className="font-mono">{database}</span> as a SQL dump, JSON or an Excel workbook, read from one consistent
          snapshot. Streams straight to your downloads, so large databases are fine.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-sm">Tables ({selected.size} of {tables.length})</Label>
            <Button variant="ghost" size="sm" onClick={() => setSelected(all ? new Set() : new Set(tables.map((t) => t.name)))}>
              {all ? 'Select none' : 'Select all'}
            </Button>
          </div>
          <ScrollArea className="h-56 rounded-md border [&_[data-slot=scroll-area-viewport]>div]:!block">
            <ul className="p-1">
              {tables.map((t) => {
                const Icon = t.kind === 'table' ? Table2 : Eye;
                return (
                  <li key={t.name}>
                    <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent">
                      <Checkbox checked={selected.has(t.name)} onCheckedChange={(v) => toggle(t.name, v === true)} />
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 truncate font-mono">{t.name}</span>
                      <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                        {t.kind === 'table' ? `~${formatCount(t.rowEstimate ?? 0)} rows · ${formatBytes(t.dataBytes)}` : 'view'}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        </div>

        <fieldset className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <legend className="sr-only">Format</legend>
          <span className="font-medium">Format</span>
          {(
            [
              ['sql', 'SQL'],
              ['json', 'JSON'],
              ['xlsx', 'Excel (.xlsx)'],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className="flex items-center gap-2">
              <input type="radio" name="ex-format" checked={format === v} onChange={() => setFormat(v)} /> {l}
            </label>
          ))}
        </fieldset>

        {format !== 'sql' && (
          <p className="text-xs text-muted-foreground">
            {format === 'json'
              ? 'Data only: one JSON object with an array of rows per table. Numbers stay numbers, DECIMAL values are strings so no digit is lost, binary values are 0x… hex.'
              : 'Data only: one sheet per table with a bold, frozen header row. Dates become real Excel dates; numbers longer than 15 digits stay text so Excel doesn’t round them.'}
          </p>
        )}

        <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
          {sql && <>
          <Opt id="ex-structure" label="Structure (CREATE TABLE)" checked={structure} onChange={setStructure} />
          <Opt id="ex-data" label="Data (INSERT)" checked={data} onChange={setData} />
          <Opt id="ex-drop" label="Add DROP TABLE IF EXISTS" checked={dropTable} onChange={setDropTable} disabled={!structure} />
          <Opt id="ex-triggers" label="Triggers" checked={triggers} onChange={setTriggers} disabled={!structure} />
          <Opt id="ex-routines" label="Procedures and functions" checked={routines} onChange={setRoutines} disabled={!structure} />
          <Opt id="ex-events" label="Events" checked={events} onChange={setEvents} disabled={!structure} />
          </>}
          {format !== 'xlsx' && <Opt id="ex-gzip" label="Compress (.gz)" checked={gzip} onChange={setGzip} />}
        </div>

        <div className="flex items-center gap-4">
          <Button asChild disabled={disabled} aria-disabled={disabled}>
            <a href={disabled ? undefined : href} download>
              <Download className="mr-1 h-4 w-4" aria-hidden /> Download {ext}
            </a>
          </Button>
          <span className="text-xs text-muted-foreground">~{formatBytes(size)} of table data before compression</span>
        </div>
        {sql && (
          <p className="text-xs text-muted-foreground">
            Views, triggers, procedures, functions and events are written without their DEFINER so the dump restores on any server.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Opt({ id, label, checked, onChange, disabled }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked && !disabled} onCheckedChange={(v) => onChange(v === true)} disabled={disabled} />
      <Label htmlFor={id} className="font-normal">{label}</Label>
    </div>
  );
}
