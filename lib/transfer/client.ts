import type { Filter } from '@/lib/explorer/types';
import type { Delimiter, NullMarker } from './csv';

export interface ExportOptions {
  database: string;
  tables?: string[];
  format: 'sql' | 'csv' | 'json' | 'xlsx';
  structure?: boolean;
  data?: boolean;
  dropTable?: boolean;
  triggers?: boolean;
  routines?: boolean;
  events?: boolean;
  gzip?: boolean;
  nullAs?: NullMarker;
  delimiter?: Delimiter;
  bom?: boolean;
  filters?: Filter[];
}

/** Builds the GET /api/export URL. Downloads go straight to the browser (no buffering in JS). */
export function exportUrl(o: ExportOptions): string {
  const p = new URLSearchParams({ database: o.database, format: o.format });
  if (o.tables) p.set('tables', JSON.stringify(o.tables));
  const flag = (k: string, v: boolean | undefined) => v !== undefined && p.set(k, v ? '1' : '0');
  flag('structure', o.structure);
  flag('data', o.data);
  flag('dropTable', o.dropTable);
  flag('triggers', o.triggers);
  flag('routines', o.routines);
  flag('events', o.events);
  flag('gzip', o.gzip);
  flag('bom', o.bom);
  if (o.nullAs) p.set('nullAs', o.nullAs);
  if (o.delimiter) p.set('delimiter', o.delimiter);
  if (o.filters?.length) p.set('filters', JSON.stringify(o.filters));
  return `/api/export?${p}`;
}

export const formatBytesShort = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`;
