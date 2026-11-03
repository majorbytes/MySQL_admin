import 'server-only';
import { escapeId } from 'mysql2';
import type { RowDataPacket } from 'mysql2/promise';
import { withConnection } from '@/lib/db/connection';
import { getDialect, withStatementTimeout } from '@/lib/db/dialect';
import { serializeCell } from '@/lib/query/serialize';
import type { Filter, RowsQuery, RowsResponse, RowsTotal, TableStructure } from './types';

const COUNT_CAP = 100_000;
const ESTIMATE_THRESHOLD = 100_000;
const DEFERRED_JOIN_MIN_OFFSET = 1_000;
const DATA_TIMEOUT_MS = 15_000;
const COUNT_TIMEOUT_MS = 5_000;

export class ExplorerError extends Error {
  constructor(message: string, public code: string, public status = 400) {
    super(message);
  }
}

const id = (name: string) => escapeId(name, true); // dots are literal, never qualifiers
const escapeLike = (v: string) => v.replace(/[\\%_]/g, '\\$&');

export function compileWhere(filters: Filter[], columns: Set<string>): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  for (const f of filters) {
    if (!columns.has(f.column)) throw new ExplorerError(`Unknown column "${f.column}"`, 'BAD_COLUMN');
    const col = id(f.column);
    switch (f.op) {
      case 'eq': parts.push(`${col} = ?`); params.push(f.value); break;
      case 'neq': parts.push(`${col} <> ?`); params.push(f.value); break;
      case 'lt': parts.push(`${col} < ?`); params.push(f.value); break;
      case 'lte': parts.push(`${col} <= ?`); params.push(f.value); break;
      case 'gt': parts.push(`${col} > ?`); params.push(f.value); break;
      case 'gte': parts.push(`${col} >= ?`); params.push(f.value); break;
      case 'contains': parts.push(`${col} LIKE ?`); params.push(`%${escapeLike(f.value)}%`); break;
      case 'starts': parts.push(`${col} LIKE ?`); params.push(`${escapeLike(f.value)}%`); break;
      case 'ends': parts.push(`${col} LIKE ?`); params.push(`%${escapeLike(f.value)}`); break;
      case 'in': {
        const vals = f.value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 1_000);
        if (vals.length === 0) {
          throw new ExplorerError(`"in" filter on ${f.column} needs at least one value`, 'BAD_FILTER');
        }
        parts.push(`${col} IN (?)`);
        params.push(vals);
        break;
      }
      case 'null': parts.push(`${col} IS NULL`); break;
      case 'notnull': parts.push(`${col} IS NOT NULL`); break;
    }
  }
  return { sql: parts.length ? ` WHERE ${parts.join(' AND ')}` : '', params };
}

function compileOrderBy(q: RowsQuery, pk: string[], columns: Set<string>, alias?: string): string {
  const pre = alias ? `${alias}.` : '';
  const dir = q.dir === 'desc' ? 'DESC' : 'ASC';
  const parts: string[] = [];
  if (q.sort) {
    if (!columns.has(q.sort)) throw new ExplorerError(`Unknown sort column "${q.sort}"`, 'BAD_COLUMN');
    parts.push(`${pre}${id(q.sort)} ${dir}`);
  }
  // PK tiebreaker → deterministic pagination
  for (const k of pk) if (k !== q.sort) parts.push(`${pre}${id(k)} ${q.sort ? 'ASC' : dir}`);
  return parts.length ? ` ORDER BY ${parts.join(', ')}` : '';
}

export async function fetchRows(database: string, s: TableStructure, q: RowsQuery): Promise<RowsResponse> {
  const t0 = performance.now();
  const dialect = await getDialect();
  const names = s.columns.map((c) => c.name);
  const colSet = new Set(names);
  const pk = s.primaryKey;
  const tbl = id(s.table.name);
  const offset = (q.page - 1) * q.pageSize;
  const where = compileWhere(q.filters, colSet);
  const deferred = pk.length > 0 && offset >= DEFERRED_JOIN_MIN_OFFSET;

  const dataSql = deferred
    ? `SELECT ${names.map((n) => `t.${id(n)}`).join(', ')} FROM ${tbl} t
       JOIN (SELECT ${pk.map(id).join(', ')} FROM ${tbl}${where.sql}${compileOrderBy(q, pk, colSet)} LIMIT ? OFFSET ?) k
         ON ${pk.map((k) => `t.${id(k)} = k.${id(k)}`).join(' AND ')}
       ${compileOrderBy(q, pk, colSet, 't')}`
    : `SELECT ${names.map(id).join(', ')} FROM ${tbl}${where.sql}${compileOrderBy(q, pk, colSet)} LIMIT ? OFFSET ?`;

  const dataP = withConnection(database, async (c) => {
    const [rows] = await c.query({
      sql: withStatementTimeout(dialect, dataSql, DATA_TIMEOUT_MS),
      values: [...where.params, q.pageSize, offset],
      rowsAsArray: true,
    });
    return (rows as unknown as unknown[][]).map((r) => r.map(serializeCell));
  });

  const est = s.table.rowEstimate;
  const totalP: Promise<RowsTotal> =
    q.filters.length === 0 && est !== null && est > ESTIMATE_THRESHOLD
      ? Promise.resolve({ value: est, exact: false, capped: false })
      : withConnection(database, async (c) => {
          const sql = `SELECT COUNT(*) AS n FROM (SELECT 1 FROM ${tbl}${where.sql} LIMIT ${COUNT_CAP + 1}) x`;
          const [r] = await c.query<RowDataPacket[]>(
            withStatementTimeout(dialect, sql, COUNT_TIMEOUT_MS),
            where.params,
          );
          const n = Number(r[0]?.n ?? 0);
          return n > COUNT_CAP
            ? { value: COUNT_CAP, exact: false, capped: true }
            : { value: n, exact: true, capped: false };
        }).catch((): RowsTotal => ({ value: null, exact: false, capped: false })); // count is best-effort

  const [rows, total] = await Promise.all([dataP, totalP]);
  return {
    rows,
    total,
    page: q.page,
    pageSize: q.pageSize,
    elapsedMs: Math.round(performance.now() - t0),
    strategy: deferred ? 'deferred-join' : 'offset',
  };
}
