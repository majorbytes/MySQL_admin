/** Designer: data model, auto layout and the SVG renderer (pure, used on screen and for export). */

export interface DesignerColumn {
  name: string;
  type: string;
  nullable: boolean;
  pk: boolean;
  fk: boolean;
}
export interface DesignerTable {
  name: string;
  view: boolean;
  columns: DesignerColumn[];
}
export interface DesignerRelation {
  name: string;
  table: string;
  columns: string[];
  refDatabase: string;
  refTable: string;
  refColumns: string[];
}
export interface DesignerModel {
  database: string;
  tables: DesignerTable[];
  relations: DesignerRelation[];
}
export type Positions = Record<string, { x: number; y: number }>;

export interface Palette {
  background: string;
  box: string;
  border: string;
  header: string;
  headerView: string;
  headerText: string;
  text: string;
  muted: string;
  key: string;
  line: string;
  highlight: string;
  sans: string;
  mono: string;
}

export const LIGHT: Palette = {
  background: '#ffffff', box: '#ffffff', border: '#9aa5b1', header: '#e8eef5', headerView: '#eef3e8', headerText: '#1f2933',
  text: '#1f2933', muted: '#7b8794', key: '#c27c0e', line: '#5b6b7d', highlight: '#2563eb',
  sans: 'Helvetica, Arial, sans-serif', mono: 'Courier, "Courier New", monospace',
};
/** jsPDF's built-in fonts: svg2pdf matches a single family name, not a CSS fallback list. */
export const PDF: Palette = { ...LIGHT, sans: 'helvetica', mono: 'courier' };
export const DARK: Palette = {
  background: 'transparent', box: '#1b1f24', border: '#4a5562', header: '#262d36', headerView: '#26302a', headerText: '#e5e9f0',
  text: '#d8dee9', muted: '#8a95a3', key: '#e3a33b', line: '#8796a8', highlight: '#60a5fa',
  sans: 'Inter, ui-sans-serif, system-ui, sans-serif', mono: 'ui-monospace, Menlo, Consolas, "Courier New", monospace',
};

const CHAR = 7.3; // width of a 12px monospace character
const ROW = 19;
const HEAD = 26;
const GAP_X = 90;
const GAP_Y = 36;
const MAX_TYPE = 22;

export interface Options {
  keysOnly: boolean;
  showTypes: boolean;
}

const shortType = (t: string) => (t.length > MAX_TYPE ? `${t.slice(0, MAX_TYPE - 1)}…` : t);

export function visibleColumns(t: DesignerTable, o: Options): { cols: DesignerColumn[]; hidden: number } {
  if (!o.keysOnly) return { cols: t.columns, hidden: 0 };
  const cols = t.columns.filter((c) => c.pk || c.fk);
  return { cols, hidden: t.columns.length - cols.length };
}

export function boxSize(t: DesignerTable, o: Options) {
  const { cols, hidden } = visibleColumns(t, o);
  const nameW = t.name.length * 8.2 + 40;
  const colW = Math.max(0, ...cols.map((c) => (c.name.length + (o.showTypes ? shortType(c.type).length + 2 : 0)) * CHAR + 44));
  const width = Math.round(Math.min(420, Math.max(170, nameW, colW)));
  const rows = cols.length + (hidden ? 1 : 0);
  return { width, height: HEAD + rows * ROW + 8 };
}

/** Parents to the left of the tables that reference them; long columns wrap. */
export function autoLayout(m: DesignerModel, o: Options): Positions {
  const names = new Set(m.tables.map((t) => t.name));
  const parents = new Map<string, Set<string>>();
  for (const r of m.relations) {
    if (r.refDatabase !== m.database || !names.has(r.refTable) || r.refTable === r.table) continue;
    if (!parents.has(r.table)) parents.set(r.table, new Set());
    parents.get(r.table)!.add(r.refTable);
  }
  const level = new Map<string, number>();
  const visit = (t: string, seen: Set<string>): number => {
    if (level.has(t)) return level.get(t)!;
    if (seen.has(t)) return 0; // cycle
    seen.add(t);
    const ps = [...(parents.get(t) ?? [])];
    const l = ps.length ? 1 + Math.max(...ps.map((p) => visit(p, seen))) : 0;
    level.set(t, l);
    return l;
  };
  for (const t of m.tables) visit(t.name, new Set());

  // Unrelated tables go last, in their own columns
  const related = new Set<string>([...parents.keys(), ...[...parents.values()].flatMap((s) => [...s])]);
  const groups = new Map<number, DesignerTable[]>();
  const loose: DesignerTable[] = [];
  for (const t of m.tables) {
    if (!related.has(t.name)) loose.push(t);
    else {
      const l = level.get(t.name) ?? 0;
      if (!groups.has(l)) groups.set(l, []);
      groups.get(l)!.push(t);
    }
  }
  const columns: DesignerTable[][] = [...groups.keys()].sort((a, b) => a - b).map((k) => groups.get(k)!);
  if (loose.length) columns.push(loose);

  const pos: Positions = {};
  const MAX_H = 1100;
  let x = 40;
  for (const col of columns) {
    let y = 40;
    let colW = 0;
    for (const t of col) {
      const s = boxSize(t, o);
      if (y > 40 && y + s.height > MAX_H) {
        x += colW + GAP_X;
        y = 40;
        colW = 0;
      }
      pos[t.name] = { x, y };
      y += s.height + GAP_Y;
      colW = Math.max(colW, s.width);
    }
    x += colW + GAP_X;
  }
  return pos;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function bounds(m: DesignerModel, pos: Positions, o: Options) {
  let w = 400;
  let h = 300;
  for (const t of m.tables) {
    const p = pos[t.name];
    if (!p) continue;
    const s = boxSize(t, o);
    w = Math.max(w, p.x + s.width + 40);
    h = Math.max(h, p.y + s.height + 40);
  }
  return { width: Math.ceil(w), height: Math.ceil(h) };
}

/** The whole diagram as one standalone SVG document. */
export function renderSvg(m: DesignerModel, pos: Positions, o: Options, pal: Palette, highlight?: string | null): string {
  const { width, height } = bounds(m, pos, o);
  const boxes = new Map(m.tables.map((t) => [t.name, t]));
  const rowY = (t: DesignerTable, col: string) => {
    const { cols } = visibleColumns(t, o);
    const i = cols.findIndex((c) => c.name === col);
    return HEAD + (i < 0 ? 0 : i) * ROW + ROW / 2 + 2;
  };

  const lines: string[] = [];
  for (const r of m.relations) {
    if (r.refDatabase !== m.database) continue;
    const a = boxes.get(r.table);
    const b = boxes.get(r.refTable);
    const pa = pos[r.table];
    const pb = pos[r.refTable];
    if (!a || !b || !pa || !pb) continue;
    const sa = boxSize(a, o);
    const sb = boxSize(b, o);
    const y1 = pa.y + rowY(a, r.columns[0]);
    const y2 = pb.y + rowY(b, r.refColumns[0]);
    let x1: number, x2: number, d1: number, d2: number;
    if (r.table === r.refTable) {
      x1 = pa.x + sa.width;
      x2 = x1;
      d1 = 1;
      d2 = 1;
    } else if (pa.x + sa.width / 2 >= pb.x + sb.width / 2) {
      x1 = pa.x;
      x2 = pb.x + sb.width;
      d1 = -1;
      d2 = 1;
    } else {
      x1 = pa.x + sa.width;
      x2 = pb.x;
      d1 = 1;
      d2 = -1;
    }
    const k = Math.max(40, Math.abs(x2 - x1) / 2);
    const hot = highlight && (highlight === r.table || highlight === r.refTable);
    const color = hot ? pal.highlight : pal.line;
    const title = `${r.table}(${r.columns.join(', ')}) → ${r.refTable}(${r.refColumns.join(', ')}) [${r.name}]`;
    lines.push(
      `<g><title>${esc(title)}</title>` +
        `<path d="M${x1} ${y1} C ${x1 + d1 * k} ${y1}, ${x2 + d2 * k} ${y2}, ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${hot ? 2 : 1.4}"/>` +
        // many side: a small fork; one side: a bar
        `<path d="M${x1 + d1 * 10} ${y1} L ${x1} ${y1 - 5} M ${x1 + d1 * 10} ${y1} L ${x1} ${y1 + 5}" stroke="${color}" stroke-width="1.4" fill="none"/>` +
        `<path d="M${x2 + d2 * 8} ${y2 - 5} L ${x2 + d2 * 8} ${y2 + 5}" stroke="${color}" stroke-width="1.4"/>` +
        `</g>`,
    );
  }

  const tables: string[] = [];
  for (const t of m.tables) {
    const p = pos[t.name];
    if (!p) continue;
    const s = boxSize(t, o);
    const { cols, hidden } = visibleColumns(t, o);
    const hot = highlight === t.name;
    const parts: string[] = [];
    parts.push(
      `<rect width="${s.width}" height="${s.height}" rx="5" fill="${pal.box}" stroke="${hot ? pal.highlight : pal.border}" stroke-width="${hot ? 2 : 1}"/>`,
      `<path d="M0 5 a5 5 0 0 1 5 -5 h${s.width - 10} a5 5 0 0 1 5 5 v${HEAD - 5} h-${s.width} z" fill="${t.view ? pal.headerView : pal.header}" data-drag="1" style="cursor:move"/>`,
      `<text x="10" y="17" font-family="${esc(pal.sans)}" font-size="13" font-weight="bold" fill="${pal.headerText}" data-drag="1" style="cursor:move">${esc(t.name)}</text>`,
    );
    if (t.view) parts.push(`<text x="${s.width - 10}" y="17" text-anchor="end" font-family="${esc(pal.sans)}" font-size="10" fill="${pal.muted}">VIEW</text>`);
    cols.forEach((c, i) => {
      const y = HEAD + i * ROW + ROW / 2 + 6;
      // Shapes, not glyphs, so every renderer (and the PDF fonts) draws them: ● primary key, ▶ foreign key
      const cy = y - 4;
      parts.push(
        c.pk ? `<circle cx="14" cy="${cy}" r="3.6" fill="${pal.key}"><title>Primary key</title></circle>` : '',
        !c.pk && c.fk ? `<path d="M10.5 ${cy - 4} L 17.5 ${cy} L 10.5 ${cy + 4} Z" fill="${pal.key}"><title>Foreign key</title></path>` : '',
        c.pk && c.fk ? `<path d="M18 ${cy - 3} L 22 ${cy} L 18 ${cy + 3} Z" fill="${pal.key}"/>` : '',
        `<text x="24" y="${y}" font-family="${esc(pal.mono)}" font-size="12" fill="${pal.text}"${c.pk ? ' font-weight="700"' : ''}>${esc(c.name)}</text>`,
        o.showTypes
          ? `<text x="${s.width - 9}" y="${y}" text-anchor="end" font-family="${esc(pal.mono)}" font-size="11" fill="${pal.muted}">${esc(shortType(c.type))}</text>`
          : '',
      );
    });
    if (hidden) {
      parts.push(`<text x="24" y="${HEAD + cols.length * ROW + ROW / 2 + 6}" font-family="${esc(pal.sans)}" font-size="11" fill="${pal.muted}">+ ${hidden} more column${hidden === 1 ? '' : 's'}</text>`);
    }
    tables.push(`<g transform="translate(${Math.round(p.x)} ${Math.round(p.y)})" data-table="${esc(t.name)}">${parts.join('')}</g>`);
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    (pal.background !== 'transparent' ? `<rect width="${width}" height="${height}" fill="${pal.background}"/>` : '') +
    `<g>${lines.join('')}</g><g>${tables.join('')}</g></svg>`
  );
}
