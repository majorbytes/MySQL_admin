'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import { Check, Download, FileImage, FileText, LayoutGrid, Loader2, Minus, Plus, TriangleAlert } from 'lucide-react';
import { saveDesignerLayoutAction } from '@/app/actions/designer';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { HelpTip } from '@/components/help/help-tip';
import { DARK, LIGHT, PDF, autoLayout, bounds, renderSvg, type DesignerModel, type Options, type Positions } from '@/lib/designer/model';

const enc = encodeURIComponent;

function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** phpMyAdmin-style Designer: drag tables, see foreign keys, export the diagram. */
export function Designer({ model, saved }: { model: DesignerModel; saved: Positions | null }) {
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const [opts, setOpts] = useState<Options>({ keysOnly: false, showTypes: true });
  const [pos, setPos] = useState<Positions>(() => {
    const auto = autoLayout(model, { keysOnly: false, showTypes: true });
    return { ...auto, ...Object.fromEntries(Object.entries(saved ?? {}).filter(([k]) => k in auto)) };
  });
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: 'saving' | 'saved' | 'error'; text?: string } | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const drag = useRef<{ table: string; dx: number; dy: number; moved: boolean; startX: number; startY: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const palette = resolvedTheme === 'light' ? LIGHT : DARK;
  const svg = useMemo(() => renderSvg(model, pos, opts, palette, hover), [model, pos, opts, palette, hover]);
  const size = bounds(model, pos, opts);
  const external = model.relations.filter((r) => r.refDatabase !== model.database).length;

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const persist = (next: Positions) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setStatus({ kind: 'saving' });
      const r = await saveDesignerLayoutAction({ database: model.database, layout: next }).catch((e: Error) => ({ ok: false as const, error: e.message }));
      setStatus(r.ok ? { kind: 'saved' } : { kind: 'error', text: r.error });
    }, 700);
  };

  const point = (e: React.PointerEvent) => {
    const r = wrap.current!.querySelector('svg')!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const el = e.target as Element;
    const g = el.closest('[data-table]');
    if (!g || !el.closest('[data-drag]') || e.button !== 0) return;
    const table = g.getAttribute('data-table')!;
    const p = point(e);
    drag.current = { table, dx: p.x - pos[table].x, dy: p.y - pos[table].y, moved: false, startX: e.clientX, startY: e.clientY };
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) {
      const g = (e.target as Element).closest('[data-table]');
      const name = g?.getAttribute('data-table') ?? null;
      if (name !== hover) setHover(name);
      return;
    }
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return;
      // Capture only once it is really a drag, so double-clicks still reach the table
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      d.moved = true;
    }
    const p = point(e);
    setPos((ps) => ({ ...ps, [d.table]: { x: Math.max(0, Math.round(p.x - d.dx)), y: Math.max(0, Math.round(p.y - d.dy)) } }));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) persist(pos);
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    const g = (e.target as Element).closest('[data-table]');
    if (g) router.push(`/db/${enc(model.database)}/tables/${enc(g.getAttribute('data-table')!)}/structure`);
  };

  const relayout = () => {
    const next = autoLayout(model, opts);
    setPos(next);
    persist(next);
  };

  async function exportAs(kind: 'svg' | 'png' | 'pdf') {
    setExporting(kind);
    try {
      const base = `${model.database}-diagram`;
      const text = renderSvg(model, pos, opts, kind === 'pdf' ? PDF : LIGHT, null);
      if (kind === 'svg') {
        download(`${base}.svg`, new Blob([text], { type: 'image/svg+xml' }));
      } else if (kind === 'png') {
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
        await img.decode();
        const scale = 2;
        const canvas = document.createElement('canvas');
        canvas.width = size.width * scale;
        canvas.height = size.height * scale;
        const ctx = canvas.getContext('2d')!;
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
        if (blob) download(`${base}.png`, blob);
      } else {
        const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
        const el = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement as unknown as SVGElement;
        // Lay the diagram on a page in its own aspect ratio, with a title line
        const landscape = size.width >= size.height;
        const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
        const pw = doc.internal.pageSize.getWidth();
        const ph = doc.internal.pageSize.getHeight();
        const margin = 28;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.text(`Database ${model.database}`, margin, margin + 4);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(`${model.tables.length} tables, ${model.relations.length} foreign keys · Squeal Admin Designer`, pw - margin, margin + 4, { align: 'right' });
        const k = Math.min((pw - margin * 2) / size.width, (ph - margin * 2 - 16) / size.height);
        await svg2pdf(el, doc, { x: margin, y: margin + 16, width: size.width * k, height: size.height * k });
        doc.save(`${base}.pdf`);
      }
    } finally {
      setExporting(null);
    }
  }

  if (!model.tables.length) return <p className="text-sm text-muted-foreground">This database has no tables yet.</p>;

  return (
    <div className="flex h-[calc(100dvh-8.5rem)] min-h-96 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
        <Button size="sm" variant="outline" className="h-7" onClick={relayout}>
          <LayoutGrid className="mr-1 h-3.5 w-3.5" aria-hidden /> Auto layout
        </Button>
        <label className="flex items-center gap-1.5">
          <Checkbox checked={opts.keysOnly} onCheckedChange={(v) => setOpts((o) => ({ ...o, keysOnly: v === true }))} /> Keys only
        </label>
        <label className="flex items-center gap-1.5">
          <Checkbox checked={opts.showTypes} onCheckedChange={(v) => setOpts((o) => ({ ...o, showTypes: v === true }))} /> Column types
        </label>
        <span className="inline-flex items-center gap-1">
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(2)))} aria-label="Zoom out"><Minus className="h-3.5 w-3.5" /></Button>
          <button type="button" className="w-12 text-center tabular-nums hover:underline" onClick={() => setZoom(1)} title="Reset zoom">{Math.round(zoom * 100)}%</button>
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))} aria-label="Zoom in"><Plus className="h-3.5 w-3.5" /></Button>
        </span>
        <span className="inline-flex items-center gap-1.5">
          Export:
          <Button size="sm" variant="outline" className="h-7" onClick={() => exportAs('svg')} disabled={!!exporting}><Download className="mr-1 h-3.5 w-3.5" aria-hidden /> SVG</Button>
          <Button size="sm" variant="outline" className="h-7" onClick={() => exportAs('png')} disabled={!!exporting}><FileImage className="mr-1 h-3.5 w-3.5" aria-hidden /> PNG</Button>
          <Button size="sm" variant="outline" className="h-7" onClick={() => exportAs('pdf')} disabled={!!exporting}>
            {exporting === 'pdf' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileText className="mr-1 h-3.5 w-3.5" aria-hidden />} PDF
          </Button>
        </span>
        <HelpTip label="Designer" href="/help/databases#designer">
          Drag a table by its title to move it; double-click it to open its structure. Lines are foreign keys: the fork is
          at the referencing table, the bar at the referenced one. A dot marks primary key columns, a triangle foreign key columns. Positions are saved for everyone using this server. Add
          or change foreign keys in each table&apos;s Relation view.
        </HelpTip>
        <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground" role="status">
          {status?.kind === 'saving' && <><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Saving layout…</>}
          {status?.kind === 'saved' && <><Check className="h-3 w-3" aria-hidden /> Layout saved</>}
          {status?.kind === 'error' && <span className="inline-flex items-center gap-1 text-destructive"><TriangleAlert className="h-3 w-3" aria-hidden /> {status.text}</span>}
          {!status && `${model.tables.length} tables · ${model.relations.length} foreign keys${external ? ` (${external} to other databases, not drawn)` : ''}`}
        </span>
      </div>
      <div
        ref={wrap}
        className="relative flex-1 touch-none select-none overflow-auto rounded-md border bg-[radial-gradient(circle,var(--border)_1px,transparent_1px)] [background-size:20px_20px]"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => !drag.current && setHover(null)}
        onDoubleClick={onDoubleClick}
        data-testid="designer-canvas"
      >
        <div
          style={{ width: size.width * zoom, height: size.height * zoom }}
          className="[&>svg]:origin-top-left"
          // The SVG is built by our own renderer from escaped names (see renderSvg)
          dangerouslySetInnerHTML={{ __html: svg.replace('<svg ', `<svg style="transform:scale(${zoom})" `) }}
        />
      </div>
    </div>
  );
}
