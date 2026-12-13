'use server';
import type { RowDataPacket } from 'mysql2/promise';
import type { ActionResult } from '@/lib/db/types';
import { withConnection } from '@/lib/db/connection';
import { TIMEOUT_ERRNOS, getDialect, withStatementTimeout } from '@/lib/db/dialect';
import { getTableStructure } from '@/lib/explorer/metadata';
import { SearchCriteriaSchema, displaySql, searchWhere, searchableColumns, type SearchCriteria } from '@/lib/explorer/db-search';
import { quoteId } from '@/lib/schema/ddl';

const TIMEOUT_MS = 30_000;
const SHOW_ROWS = 100;

function fail(e: unknown): { ok: false; error: string; code?: string } {
  if ((e as Error)?.name === 'UnauthenticatedError') return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  const err = e as { errno?: number; sqlMessage?: string; message?: string };
  return { ok: false, error: err.sqlMessage ? `#${err.errno} - ${err.sqlMessage}` : (err.message ?? 'Search failed') };
}

async function prepare(database: string, table: string, criteria: SearchCriteria) {
  const c = SearchCriteriaSchema.parse(criteria);
  const s = await getTableStructure(String(database), String(table));
  if (!s) throw new Error(`Table "${table}" not found`);
  const cols = searchableColumns(s.columns, c);
  return { c, s, cols, w: searchWhere(cols, c) };
}

/** Number of matching rows in one table (the client calls this table by table, for live progress). */
export async function searchTableAction(input: {
  database: string;
  table: string;
  criteria: SearchCriteria;
}): Promise<ActionResult<{ count: number; columns: number; sql: string | null; timedOut?: boolean }>> {
  try {
    const { cols, w } = await prepare(input.database, input.table, input.criteria);
    if (!w) return { ok: true, data: { count: 0, columns: 0, sql: null } };
    const dialect = await getDialect();
    const sql = withStatementTimeout(dialect, `SELECT COUNT(*) AS n FROM ${quoteId(input.table)} WHERE ${w.where}`, TIMEOUT_MS);
    try {
      const [[r]] = await withConnection(input.database, (conn) => conn.query<RowDataPacket[]>(sql, w.values));
      return { ok: true, data: { count: Number(r?.n ?? 0), columns: cols.length, sql: displaySql(input.table, w) } };
    } catch (e) {
      if (TIMEOUT_ERRNOS.has((e as { errno?: number }).errno ?? 0)) {
        return { ok: true, data: { count: 0, columns: cols.length, sql: displaySql(input.table, w), timedOut: true } };
      }
      throw e;
    }
  } catch (e) {
    return fail(e);
  }
}

/** The first matching rows of one table, shown under its result line. */
export async function searchRowsAction(input: {
  database: string;
  table: string;
  criteria: SearchCriteria;
}): Promise<ActionResult<{ columns: string[]; rows: (string | null)[][]; more: boolean }>> {
  try {
    const { s, w } = await prepare(input.database, input.table, input.criteria);
    if (!w) return { ok: true, data: { columns: [], rows: [], more: false } };
    const dialect = await getDialect();
    const names = s.columns.map((c) => c.name);
    const sql = withStatementTimeout(
      dialect,
      `SELECT ${names.map(quoteId).join(', ')} FROM ${quoteId(input.table)} WHERE ${w.where} LIMIT ${SHOW_ROWS + 1}`,
      TIMEOUT_MS,
    );
    const [rows] = await withConnection(input.database, (conn) => conn.query<RowDataPacket[]>({ sql, values: w.values, rowsAsArray: true }));
    const list = (rows as unknown as unknown[][]).slice(0, SHOW_ROWS).map((r) =>
      r.map((v) => (v == null ? null : Buffer.isBuffer(v) ? `0x${v.toString('hex').slice(0, 64)}${v.length > 32 ? '…' : ''}` : String(v).slice(0, 300))),
    );
    return { ok: true, data: { columns: names, rows: list, more: rows.length > SHOW_ROWS } };
  } catch (e) {
    return fail(e);
  }
}
