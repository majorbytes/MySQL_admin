'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Eraser, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CHARTS, seriesValue, type ChartDef, type StatusSample } from '@/lib/server/monitor-shared';
import { cn } from '@/lib/utils';

const INTERVALS = [2, 5, 10, 30, 60];
const SPANS = [5, 15, 30, 60];
const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'];
const selectCls = 'h-8 rounded-md border bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface Point {
  t: number;
  v: (number | null)[];
}

/** Turns raw samples into chart points: gauges as read, counters as a rate between samples. */
function toPoints(def: ChartDef, samples: StatusSample[]): Point[] {
  const scale = def.unit === '/min' ? 60 : 1;
  const out: Point[] = [];
  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    const prev = samples[i - 1];
    const hasRate = def.series.some((s) => s.kind === 'rate');
    if (hasRate && !prev) continue;
    const dt = prev ? (cur.t - prev.t) / 1000 : 0;
    out.push({
      t: cur.t,
      v: def.series.map((s) => {
        const now = seriesValue(s, cur.values);
        if (now === undefined) return null;
        if (s.kind === 'gauge') return now;
        const before = seriesValue(s, prev!.values);
        // A counter going down means FLUSH STATUS or a restart: leave a gap
        if (before === undefined || now < before || dt <= 0) return null;
        return ((now - before) / dt) * scale;
      }),
    });
  }
  return out;
}

/** Axis top: four equal steps of a round size (1, 2, 2.5 or 5 × 10ⁿ). */
function niceMax(v: number) {
  if (v <= 0) return 4;
  const raw = v / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p * 4;
}

export function formatValue(v: number | null, unit: ChartDef['unit']) {
  if (v === null || !Number.isFinite(v)) return '—';
  if (unit === 'bytes/s') {
    const u = ['B', 'KiB', 'MiB', 'GiB'];
    let i = 0;
    let n = v;
    while (n >= 1024 && i < u.length - 1) {
      n /= 1024;
      i++;
    }
    return `${n.toFixed(n < 10 && i ? 1 : 0)} ${u[i]}/s`;
  }
  const digits = v === 0 || Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  return `${v.toLocaleString('en-US', { maximumFractionDigits: digits })}${unit ? ` ${unit}` : ''}`;
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const H = 170;
const PAD = { top: 10, right: 12, bottom: 22, left: 58 };

function Chart({ def, points, from, to }: { def: ChartDef; points: Point[]; from: number; to: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const visible = points.filter((p) => p.t >= from);
  const top = Math.max(0, ...visible.flatMap((p) => p.v.filter((x): x is number => x !== null))) * 1.05;
  // Byte rates get round steps in the unit they are shown in (KiB, MiB…)
  const unitBase = def.unit === 'bytes/s' && top >= 1024 ? 1024 ** Math.min(3, Math.floor(Math.log(top) / Math.log(1024))) : 1;
  const max = niceMax(top / unitBase) * unitBase;
  const x = (t: number) => PAD.left + ((t - from) / (to - from)) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const last = visible.at(-1);
  const shown = hover !== null ? visible[hover] : null;

  const paths = def.series.map((_, si) => {
    let d = '';
    let pen = false;
    for (const p of visible) {
      const v = p.v[si];
      if (v === null) {
        pen = false;
        continue;
      }
      d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  });

  // Time ticks counted back from now, at most about six
  const range = to - from;
  const step = [10, 15, 30, 60, 120, 300, 600].map((s) => s * 1000).find((s) => range / s <= 6) ?? 600_000;
  const ticks: number[] = [];
  for (let back = step; back < range; back += step) ticks.push(to - back);
  const ago = (t: number) => {
    const s = Math.round((to - t) / 1000);
    return s < 60 ? `-${s} s` : `-${Math.round(s / 60)} min`;
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!visible.length) return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    let best = 0;
    for (let i = 1; i < visible.length; i++) if (Math.abs(x(visible[i].t) - px) < Math.abs(x(visible[best].t) - px)) best = i;
    setHover(best);
  };

  return (
    <section className="pma-panel" aria-labelledby={`mon-${def.id}`} data-chart={def.id}>
      <h2 id={`mon-${def.id}`} className="pma-panel-head justify-between">
        <span>{def.title}</span>
      </h2>
      <div className="pma-panel-body space-y-1.5">
        {def.series.length > 1 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs" aria-label="Legend">
            {def.series.map((s, i) => (
              <li key={s.key} className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3.5 rounded" style={{ background: COLORS[i] }} aria-hidden />
                <span className="text-muted-foreground">{s.label}</span>
                <span className="tabular-nums">{formatValue((shown ?? last)?.v[i] ?? null, def.unit)}</span>
              </li>
            ))}
          </ul>
        )}
        {def.series.length === 1 && (
          <p className="text-xs">
            <span className="text-muted-foreground">Now </span>
            <span className="tabular-nums" data-testid={`now-${def.id}`}>{formatValue((shown ?? last)?.v[0] ?? null, def.unit)}</span>
          </p>
        )}
        <div ref={box} className="relative">
          <svg
            width={width}
            height={H}
            role="img"
            aria-label={`${def.title}: ${def.series.map((s, i) => `${s.label} ${formatValue(last?.v[i] ?? null, def.unit)}`).join(', ')}`}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            className="block touch-none select-none"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <g key={f}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" strokeWidth={1} />
                <text x={PAD.left - 6} y={y(max * f) + 3.5} textAnchor="end" fontSize={10} fill="var(--muted-foreground)" className="tabular-nums">
                  {formatValue(max * f, def.unit === 'bytes/s' ? 'bytes/s' : '').replace('/s', '')}
                </text>
              </g>
            ))}
            {ticks.map((t) => (
              <text key={t} x={x(t)} y={H - 6} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
                {ago(t)}
              </text>
            ))}
            {paths.map((d, i) => (
              <path key={i} d={d} fill="none" stroke={COLORS[i]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {shown && (
              <g>
                <line x1={x(shown.t)} x2={x(shown.t)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted-foreground)" strokeWidth={1} strokeDasharray="3 3" />
                {shown.v.map((v, i) =>
                  v === null ? null : <circle key={i} cx={x(shown.t)} cy={y(v)} r={4} fill={COLORS[i]} stroke="var(--background)" strokeWidth={2} />,
                )}
              </g>
            )}
            {!visible.length && (
              <text x={PAD.left + plotW / 2} y={PAD.top + plotH / 2} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">
                Collecting data…
              </text>
            )}
          </svg>
          {shown && (
            <div
              role="tooltip"
              className="pointer-events-none absolute top-1 z-10 rounded-md border bg-popover px-2 py-1 text-xs shadow-md"
              style={x(shown.t) > width / 2 ? { right: width - x(shown.t) + 8 } : { left: x(shown.t) + 8 }}
            >
              <div className="mb-0.5 text-muted-foreground">{clock(shown.t)}</div>
              {def.series.map((s, i) => (
                <div key={s.key} className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="inline-block h-0.5 w-3 rounded" style={{ background: COLORS[i] }} aria-hidden />
                  {s.label}: <span className="tabular-nums">{formatValue(shown.v[i], def.unit)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function Monitor() {
  const [samples, setSamples] = useState<StatusSample[]>([]);
  const [interval, setIntervalS] = useState(5);
  const [span, setSpan] = useState(5);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);

  const poll = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await fetch('/api/status', { cache: 'no-store' });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
      const s = body as StatusSample;
      setError(null);
      setNow(s.t);
      // Keep at most the longest span (at the shortest interval) plus a margin
      setSamples((prev) => [...prev, s].filter((x) => x.t >= s.t - 61 * 60_000).slice(-2000));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (paused) return;
    const first = setTimeout(() => void poll(), 0);
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void poll();
    }, interval * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [paused, interval, poll]);

  // The x axis grows with the data until it covers the chosen span
  const to = now;
  const first = samples[0]?.t ?? to;
  const from = Math.max(to - span * 60_000, Math.min(first, to - 30_000));
  const charts = useMemo(() => CHARTS.map((def) => ({ def, points: toPoints(def, samples) })), [samples]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
        <Button type="button" size="sm" variant={paused ? 'default' : 'outline'} onClick={() => setPaused((p) => !p)}>
          {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />} {paused ? 'Resume' : 'Pause'}
        </Button>
        <label className="inline-flex items-center gap-1.5">
          Refresh every
          <select aria-label="Refresh rate" value={interval} onChange={(e) => setIntervalS(Number(e.target.value))} className={selectCls}>
            {INTERVALS.map((s) => (
              <option key={s} value={s}>
                {s} seconds
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5">
          Show the last
          <select aria-label="Time span" value={span} onChange={(e) => setSpan(Number(e.target.value))} className={selectCls}>
            {SPANS.map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5">
          <Checkbox checked={table} onCheckedChange={(v) => setTable(v === true)} /> Show the latest values as a table
        </label>
        <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => setSamples([])}>
          <Eraser className="h-3.5 w-3.5" /> Clear
        </Button>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {paused ? 'Paused. ' : ''}
        {samples.length ? `Last sample ${clock(samples.at(-1)!.t)}. ` : ''}
        Charts are kept only while this page is open; polling pauses while the tab is hidden.
      </p>
      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden /> Couldn&apos;t read the server status: {error}
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {charts.map(({ def, points }) => (
          <Chart key={def.id} def={def} points={points} from={from} to={to} />
        ))}
      </div>

      {table && (
        <table className={cn('pma-table w-auto text-[13px]')} data-testid="monitor-table">
          <thead>
            <tr>
              <th>Chart</th>
              <th>Series</th>
              <th className="text-right">Latest</th>
            </tr>
          </thead>
          <tbody>
            {charts.flatMap(({ def, points }) =>
              def.series.map((s, i) => (
                <tr key={`${def.id}:${s.key}`}>
                  <td>{i === 0 ? def.title : ''}</td>
                  <td>
                    {s.label} <span className="font-mono text-xs text-muted-foreground">({s.key})</span>
                  </td>
                  <td className="text-right tabular-nums">{formatValue(points.at(-1)?.v[i] ?? null, def.unit)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
