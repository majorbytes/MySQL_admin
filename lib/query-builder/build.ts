// Database › Query: phpMyAdmin's "multi-table query" (query by example).
// Pure: builds the SELECT in the browser from the grid; the query runs through the normal SQL tab.
import { quoteId } from '@/lib/schema/ddl';

export interface QbTable {
  name: string;
  view: boolean;
  columns: string[];
}
export interface QbRelation {
  table: string;
  columns: string[];
  refDatabase: string;
  refTable: string;
  refColumns: string[];
}
export interface QbModel {
  database: string;
  tables: QbTable[];
  relations: QbRelation[];
}

export const AGGREGATES = ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'GROUP_CONCAT'] as const;
export type Aggregate = (typeof AGGREGATES)[number] | '';
export type SortDir = '' | 'ASC' | 'DESC';
export type JoinType = 'INNER' | 'LEFT';

export interface QbColumn {
  /** "table.column", "table.*" or "" (unused) */
  field: string;
  alias: string;
  show: boolean;
  sort: SortDir;
  /** Position among the sorted columns (1 = first); blank = left-to-right */
  sortOrder: string;
  aggregate: Aggregate;
  /** One entry per criteria row; rows are OR-ed, cells in a row are AND-ed */
  criteria: string[];
}

export interface QbState {
  /** Tables ticked under "Use tables" (tables of chosen columns are added automatically) */
  tables: string[];
  columns: QbColumn[];
  rows: number;
  distinct: boolean;
  join: JoinType;
}

export const emptyColumn = (rows: number): QbColumn => ({
  field: '',
  alias: '',
  show: true,
  sort: '',
  sortOrder: '',
  aggregate: '',
  criteria: Array.from({ length: rows }, () => ''),
});

export const initialState = (): QbState => ({
  tables: [],
  columns: [emptyColumn(1), emptyColumn(1), emptyColumn(1)],
  rows: 1,
  distinct: false,
  join: 'INNER',
});

const splitField = (field: string) => {
  const i = field.indexOf('.');
  return i < 0 ? null : { table: field.slice(0, i), column: field.slice(i + 1) };
};

/** Drops tables and columns that no longer exist (saved state vs. the live schema). */
export function sanitizeState(model: QbModel, s: QbState): QbState {
  const byName = new Map(model.tables.map((t) => [t.name, t]));
  const ok = (field: string) => {
    const f = splitField(field);
    const t = f && byName.get(f.table);
    return !!t && (f.column === '*' || t.columns.includes(f.column));
  };
  const rows = Math.min(Math.max(1, Math.floor(s.rows) || 1), 10);
  return {
    tables: (s.tables ?? []).filter((t) => byName.has(t)),
    columns: (s.columns ?? []).slice(0, 50).map((c) => ({
      ...emptyColumn(rows),
      ...c,
      field: ok(c.field) ? c.field : '',
      aggregate: AGGREGATES.includes(c.aggregate as never) ? c.aggregate : '',
      sort: c.sort === 'ASC' || c.sort === 'DESC' ? c.sort : '',
      criteria: Array.from({ length: rows }, (_, i) => String(c.criteria?.[i] ?? '')),
    })),
    rows,
    distinct: !!s.distinct,
    join: s.join === 'LEFT' ? 'LEFT' : 'INNER',
  };
}

const NUMBER = /^-?\d+(\.\d+)?$/;
// A criterion that already starts with an operator is used as written (phpMyAdmin behaviour)
const OPERATOR = /^(=|<=>|<>|!=|<=|>=|<|>|(NOT\s+)?(LIKE|IN|BETWEEN|REGEXP|RLIKE)\b|IS\b)/i;

/** Turns one criteria cell into a condition on expr: "> 10", "LIKE 'A%'", "IS NULL", or a plain value (= value). */
export function criterionSql(expr: string, text: string): string {
  const t = text.trim();
  if (OPERATOR.test(t)) return `${expr} ${t}`;
  if (NUMBER.test(t)) return `${expr} = ${t}`;
  const unquoted = /^'[\s\S]*'$/.test(t) ? t.slice(1, -1).replace(/''/g, "'") : t;
  return `${expr} = '${unquoted.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

export interface BuildResult {
  sql: string;
  /** Tables in the order they are joined */
  tables: string[];
  warnings: string[];
}

/** Builds the SELECT for the grid, joining the used tables along their foreign keys. */
export function buildQuery(model: QbModel, state: QbState): BuildResult {
  const warnings: string[] = [];
  const known = new Set(model.tables.map((t) => t.name));
  const used = state.columns.filter((c) => splitField(c.field) && known.has(splitField(c.field)!.table));

  // Tables: those of the chosen columns in grid order (the first is the FROM table), then ticked ones
  const tables: string[] = [];
  for (const t of [...used.map((c) => splitField(c.field)!.table), ...state.tables]) if (known.has(t) && !tables.includes(t)) tables.push(t);
  if (!tables.length) return { sql: '', tables: [], warnings: ['Choose a column or tick a table under "Use tables".'] };

  const multi = tables.length > 1;
  const ref = (table: string, column: string) => (multi ? `${quoteId(table)}.${quoteId(column)}` : quoteId(column));
  const expr = (c: QbColumn) => {
    const f = splitField(c.field)!;
    return f.column === '*' ? (multi ? `${quoteId(f.table)}.*` : '*') : ref(f.table, f.column);
  };

  // FROM + joins: grow from the first table, each step following a foreign key to a table already joined
  const rels = model.relations.filter((r) => r.refDatabase === model.database && r.table !== r.refTable);
  const joined = [tables[0]];
  const joins: string[] = [];
  const pending = tables.slice(1);
  while (pending.length) {
    let found = -1;
    let on = '';
    for (let i = 0; i < pending.length && found < 0; i++) {
      const t = pending[i];
      const r = rels.find((r) => (r.table === t && joined.includes(r.refTable)) || (r.refTable === t && joined.includes(r.table)));
      if (r) {
        found = i;
        on = r.columns.map((c, k) => `${ref(r.table, c)} = ${ref(r.refTable, r.refColumns[k])}`).join(' AND ');
      }
    }
    if (found < 0) {
      // No key links the rest: every row of one table pairs with every row of the other
      const t = pending.shift()!;
      warnings.push(`No foreign key links ${t} to ${joined.join(', ')}: it is cross-joined (every row with every row). Add a criterion such as = \`table\`.\`column\` to join it.`);
      joins.push(`CROSS JOIN ${quoteId(t)}`);
      joined.push(t);
    } else {
      const [t] = pending.splice(found, 1);
      joins.push(`${state.join === 'LEFT' ? 'LEFT JOIN' : 'INNER JOIN'} ${quoteId(t)} ON ${on}`);
      joined.push(t);
    }
  }

  // SELECT list
  const shown = used.filter((c) => c.show);
  const select = shown.map((c) => {
    const base = expr(c);
    const star = base.endsWith('*');
    if (c.aggregate && star && c.aggregate !== 'COUNT') warnings.push(`${c.aggregate} needs a single column, not ${c.field}.`);
    const e = c.aggregate ? `${c.aggregate}(${star && c.aggregate === 'COUNT' ? '*' : base})` : base;
    return c.alias.trim() && !star ? `${e} AS ${quoteId(c.alias.trim())}` : e;
  });
  if (!select.length) select.push(multi ? joined.map((t) => `${quoteId(t)}.*`).join(', ') : '*');

  // WHERE (plain columns) and HAVING (aggregated ones); criteria rows are OR-ed
  const cond = (aggregated: boolean) => {
    const groups: string[] = [];
    for (let r = 0; r < state.rows; r++) {
      const parts = used
        .filter((c) => !!c.aggregate === aggregated && (c.criteria[r] ?? '').trim() && !expr(c).endsWith('*'))
        .map((c) => criterionSql(aggregated ? `${c.aggregate}(${expr(c)})` : expr(c), c.criteria[r]));
      if (parts.length) groups.push(parts.length > 1 ? parts.join(' AND ') : parts[0]);
    }
    if (groups.length <= 1) return groups[0] ?? '';
    return groups.map((g) => (g.includes(' AND ') ? `(${g})` : g)).join('\n   OR ');
  };
  const where = cond(false);
  const having = cond(true);

  // GROUP BY: needed when some shown columns are aggregated and others aren't
  const aggregated = shown.some((c) => c.aggregate);
  const groupBy = aggregated ? shown.filter((c) => !c.aggregate && !expr(c).endsWith('*')).map(expr) : [];
  if (aggregated && shown.some((c) => !c.aggregate && expr(c).endsWith('*'))) warnings.push('A * column cannot be grouped; tick an aggregate or untick Show.');

  // ORDER BY: by Sort order, then left to right
  const sorted = used
    .map((c, i) => ({ c, i, n: Number.parseInt(c.sortOrder, 10) }))
    .filter(({ c }) => c.sort && !expr(c).endsWith('*'))
    .sort((a, b) => (Number.isNaN(a.n) ? 1e9 : a.n) - (Number.isNaN(b.n) ? 1e9 : b.n) || a.i - b.i)
    .map(({ c }) => `${c.aggregate ? `${c.aggregate}(${expr(c)})` : expr(c)} ${c.sort}`);

  const lines = [
    `SELECT ${state.distinct ? 'DISTINCT ' : ''}${select.join(', ')}`,
    `FROM ${quoteId(tables[0])}`,
    ...joins.map((j) => `  ${j}`),
  ];
  if (where) lines.push(`WHERE ${where}`);
  if (groupBy.length) lines.push(`GROUP BY ${groupBy.join(', ')}`);
  if (having) lines.push(`HAVING ${having}`);
  if (sorted.length) lines.push(`ORDER BY ${sorted.join(', ')}`);
  return { sql: lines.join('\n') + ';', tables: joined, warnings };
}
