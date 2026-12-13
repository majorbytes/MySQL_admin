import { z } from 'zod';

export type TableKind = 'table' | 'view' | 'system_view';

export interface TableSummary {
  name: string;
  kind: TableKind;
  engine: string | null;
  rowEstimate: number | null; // InnoDB: approximate + possibly stale
  dataBytes: number | null;
  indexBytes: number | null;
  dataFree: number | null; // "Overhead" (reclaimable by OPTIMIZE)
  autoIncrement: string | null; // BIGINT UNSIGNED → string
  collation: string | null;
  comment: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export type ColumnKey = 'PRI' | 'UNI' | 'MUL' | '';

export interface ColumnInfo {
  name: string;
  position: number;
  dataType: string; // int, varchar, json…
  columnType: string; // int(10) unsigned, enum('a','b')…
  nullable: boolean;
  defaultValue: string | null;
  key: ColumnKey;
  extra: string; // auto_increment, VIRTUAL GENERATED, on update …
  comment: string;
  collation: string | null;
  charMaxLength: number | null;
  generationExpression: string | null;
}

export interface IndexColumn {
  name: string | null; // null = functional index part
  subPart: number | null;
  cardinality: number | null; // estimate from the last ANALYZE
  nullable: boolean;
  order: 'ASC' | 'DESC' | null;
}

export interface IndexInfo {
  name: string;
  unique: boolean;
  type: string; // BTREE | FULLTEXT | SPATIAL | HASH
  comment: string;
  packed: string | null;
  columns: IndexColumn[];
}

export interface TableStructure {
  table: TableSummary;
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  primaryKey: string[];
}

/* ---------- Row browsing ---------- */

export const FILTER_OPS = [
  'eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'contains', 'starts', 'ends', 'in', 'null', 'notnull',
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export const FILTER_OP_LABELS: Record<FilterOp, string> = {
  eq: '=', neq: '≠', lt: '<', lte: '≤', gt: '>', gte: '≥',
  contains: 'contains', starts: 'starts with', ends: 'ends with',
  in: 'in (comma list)', null: 'is NULL', notnull: 'is not NULL',
};
export const VALUELESS_OPS = new Set<FilterOp>(['null', 'notnull']);

export const FilterSchema = z.object({
  column: z.string().min(1).max(64),
  op: z.enum(FILTER_OPS),
  value: z.string().max(10_000).default(''),
});
export type Filter = z.infer<typeof FilterSchema>;

export const PAGE_SIZES = [25, 50, 100, 250, 500] as const;
export const DEFAULT_PAGE_SIZE = 25;

export const RowsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000_000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => (PAGE_SIZES as readonly number[]).includes(n), 'Invalid page size')
    .default(DEFAULT_PAGE_SIZE),
  sort: z.string().min(1).max(64).optional(),
  dir: z.enum(['asc', 'desc']).default('asc'),
  filters: z
    .string()
    .max(100_000)
    .optional()
    .transform((s, ctx): Filter[] => {
      if (!s) return [];
      try {
        return z.array(FilterSchema).max(10).parse(JSON.parse(s));
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Invalid filters' });
        return z.NEVER;
      }
    }),
});
export type RowsQuery = z.infer<typeof RowsQuerySchema>;

export interface RowsTotal {
  value: number | null; // null = unknown (count timed out)
  exact: boolean;
  capped: boolean; // true → "value+"
}

export interface RowsResponse {
  rows: import('@/lib/query/types').CellValue[][]; // ordered like TableStructure.columns
  total: RowsTotal;
  page: number;
  pageSize: number;
  elapsedMs: number;
  strategy: 'offset' | 'deferred-join';
}
