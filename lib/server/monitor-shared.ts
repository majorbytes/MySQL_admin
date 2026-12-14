// Server › Status › Monitor: which counters are polled and how they are charted (client-safe).

export type SeriesKind = 'gauge' | 'rate';
export interface SeriesDef {
  key: string;
  /** Counters added together for this series (defaults to [key]) */
  sum?: string[];
  label: string;
  kind: SeriesKind;
}
export interface ChartDef {
  id: string;
  title: string;
  /** Unit after a value; "bytes" formats as KiB/MiB */
  unit: '' | '/s' | '/min' | 'bytes/s';
  series: SeriesDef[];
}

export const CHARTS: ChartDef[] = [
  {
    id: 'connections',
    title: 'Connections',
    unit: '',
    series: [
      { key: 'Threads_connected', label: 'Connected', kind: 'gauge' },
      { key: 'Threads_running', label: 'Running', kind: 'gauge' },
    ],
  },
  { id: 'questions', title: 'Queries per second', unit: '/s', series: [{ key: 'Questions', label: 'Queries', kind: 'rate' }] },
  {
    id: 'statements',
    title: 'Statements per second',
    unit: '/s',
    series: [
      { key: 'Com_select', label: 'SELECT', kind: 'rate' },
      { key: 'Com_insert', label: 'INSERT', kind: 'rate' },
      { key: 'Com_update', label: 'UPDATE', kind: 'rate' },
      { key: 'Com_delete', label: 'DELETE', kind: 'rate' },
    ],
  },
  {
    id: 'traffic',
    title: 'Network traffic',
    unit: 'bytes/s',
    series: [
      { key: 'Bytes_received', label: 'Received', kind: 'rate' },
      { key: 'Bytes_sent', label: 'Sent', kind: 'rate' },
    ],
  },
  {
    id: 'rows',
    title: 'Row operations per second',
    unit: '/s',
    series: [
      {
        key: 'Handler_read',
        label: 'Read',
        kind: 'rate',
        sum: ['Handler_read_first', 'Handler_read_key', 'Handler_read_last', 'Handler_read_next', 'Handler_read_prev', 'Handler_read_rnd', 'Handler_read_rnd_next'],
      },
      { key: 'Handler_write', label: 'Written', kind: 'rate' },
      { key: 'Handler_update', label: 'Updated', kind: 'rate' },
      { key: 'Handler_delete', label: 'Deleted', kind: 'rate' },
    ],
  },
  {
    id: 'slow',
    title: 'Slow queries and failed connections per minute',
    unit: '/min',
    series: [
      { key: 'Slow_queries', label: 'Slow queries', kind: 'rate' },
      { key: 'Aborted_connects', label: 'Failed connections', kind: 'rate' },
      { key: 'Aborted_clients', label: 'Aborted clients', kind: 'rate' },
    ],
  },
];

export const MONITOR_KEYS = [...new Set(CHARTS.flatMap((c) => c.series.flatMap((s) => s.sum ?? [s.key])))];

/** A series' value in one sample (the sum of its counters), or undefined if the server lacks them. */
export function seriesValue(s: SeriesDef, values: Record<string, number>): number | undefined {
  const keys = s.sum ?? [s.key];
  if (!keys.some((k) => values[k] !== undefined)) return undefined;
  return keys.reduce((a, k) => a + (values[k] ?? 0), 0);
}

export interface StatusSample {
  /** Milliseconds (server clock of the web app) */
  t: number;
  values: Record<string, number>;
}
