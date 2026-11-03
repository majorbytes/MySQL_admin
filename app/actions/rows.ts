'use server';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { withConnection } from '@/lib/db/connection';
import type { ActionResult } from '@/lib/db/types';
import { getTableStructure } from '@/lib/explorer/metadata';
import type { TableStructure } from '@/lib/explorer/types';
import { isBinaryType, isComparable, isGeneratedColumn, isGeometryType } from '@/lib/rows/column-kinds';
import { buildDelete, buildInsert, buildUpdate, type Statement } from '@/lib/rows/dml';
import {
  DeleteRowsSchema, InsertRowSchema, LoadRowSchema, UpdateRowSchema,
  type DeleteRows, type InsertRow, type LoadedValue, type UpdateRow, type WireValue,
} from '@/lib/rows/types';
import { quoteId } from '@/lib/schema/ddl';

const MAX_LOADED_BINARY = 64 * 1024;

type Fail = { ok: false; error: string; code?: string };
const fail = (error: string, code?: string): Fail => ({ ok: false, error, code });

const sqlError = (err: unknown): Fail => {
  const e = err as { errno?: number; sqlMessage?: string; message?: string; name?: string };
  if (e.name === 'UnauthenticatedError') return fail('Session expired', 'UNAUTHENTICATED');
  return fail(e.sqlMessage ? `ERROR ${e.errno}: ${e.sqlMessage}` : (e.message ?? 'Query failed'));
};

/** Only base tables with a primary key are editable: the key is how a row is identified. */
async function editableTable(database: string, table: string): Promise<TableStructure | Fail> {
  const s = await getTableStructure(database, table).catch(() => null);
  if (!s) return fail('Table not found', 'NOT_FOUND');
  if (s.table.kind !== 'table') return fail('Views are read-only here');
  if (!s.primaryKey.length) return fail('Rows can only be edited in tables with a primary key');
  return s;
}

function checkKey(s: TableStructure, key: Record<string, WireValue>): Fail | null {
  const cols = Object.keys(key);
  if (cols.length !== s.primaryKey.length || !s.primaryKey.every((k) => cols.includes(k))) {
    return fail('Row key does not match the primary key. Refresh the page.');
  }
  if (cols.some((c) => key[c].kind === 'null' || key[c].kind === 'default')) return fail('Primary key values cannot be NULL');
  return null;
}

function checkColumns(s: TableStructure, values: Record<string, WireValue>): Fail | null {
  const byName = new Map(s.columns.map((c) => [c.name, c]));
  for (const [name, v] of Object.entries(values)) {
    const c = byName.get(name);
    if (!c) return fail(`Column "${name}" no longer exists. Refresh the page.`);
    if (isGeneratedColumn(c)) return fail(`Column "${name}" is generated and can't be set`);
    if (v.kind === 'null' && !c.nullable) return fail(`Column "${name}" can't be NULL`);
    if (v.kind === 'hex' && !isBinaryType(c.dataType)) return fail(`Column "${name}" isn't binary`);
  }
  return null;
}

/** WireValue → driver parameter. Binary/BIT/geometry values travel as raw bytes (geometry in MySQL's internal format). */
const toParam = (v: WireValue): string | Buffer | null =>
  v.kind === 'null' ? null : v.kind === 'hex' ? Buffer.from(v.hex, 'hex') : v.kind === 'text' ? v.text : null;

async function run(database: string, st: Statement): Promise<ResultSetHeader> {
  return withConnection(database, async (conn) => {
    // execute() = server-side prepared statement: real placeholders, no textual substitution
    const [res] = await conn.execute<ResultSetHeader>(st.sql, st.params.map(toParam));
    return res;
  });
}

export async function loadRowAction(input: z.input<typeof LoadRowSchema>): Promise<ActionResult<Record<string, LoadedValue>>> {
  const parsed = LoadRowSchema.safeParse(input);
  if (!parsed.success) return fail('Invalid request');
  const { database, table, key } = parsed.data;
  try {
    const s = await editableTable(database, table);
    if ('ok' in s) return s;
    const bad = checkKey(s, key);
    if (bad) return bad;

    const cols = s.columns;
    const select = cols.map((c) =>
      isBinaryType(c.dataType)
        ? `IF(OCTET_LENGTH(${quoteId(c.name)}) > ${MAX_LOADED_BINARY}, NULL, ${quoteId(c.name)}) AS ${quoteId(c.name)}, OCTET_LENGTH(${quoteId(c.name)}) AS ${quoteId(`__len_${c.name}`)}`
        : quoteId(c.name),
    );
    const keyCols = Object.keys(key);
    const row = await withConnection(database, async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>({
        sql: `SELECT ${select.join(', ')} FROM ${quoteId(s.table.name)} WHERE ${keyCols.map((c) => `${quoteId(c)} = ?`).join(' AND ')} LIMIT 1`,
        values: keyCols.map((c) => toParam(key[c])),
        // Keep geometry as raw bytes (mysql2 would parse it into {x, y})
        typeCast: (field, next) => (field.type === 'GEOMETRY' ? field.buffer() : next()),
      });
      return rows[0];
    });
    if (!row) return fail('This row no longer exists. It may have been deleted.', 'GONE');

    const out: Record<string, LoadedValue> = {};
    for (const c of cols) {
      const v = row[c.name] as unknown;
      if (isBinaryType(c.dataType) || isGeometryType(c.dataType)) {
        const len = row[`__len_${c.name}`] as number | null;
        if (len === null) out[c.name] = { kind: 'null' };
        else if (v === null) out[c.name] = { kind: 'tooLarge', length: Number(len) };
        else out[c.name] = { kind: 'hex', hex: Buffer.isBuffer(v) ? v.toString('hex') : Buffer.from(String(v)).toString('hex') };
      } else if (v === null || v === undefined) out[c.name] = { kind: 'null' };
      else if (Buffer.isBuffer(v)) out[c.name] = { kind: 'text', text: v.toString('utf8') };
      else out[c.name] = { kind: 'text', text: String(v) }; // numbers: server's text form (ints exact, decimals are strings)
    }
    return { ok: true, data: out };
  } catch (err) {
    return sqlError(err);
  }
}

export async function insertRowAction(input: InsertRow): Promise<ActionResult<{ insertId: string; sql: string }>> {
  const parsed = InsertRowSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid request');
  const { database, table, values } = parsed.data;
  try {
    const s = await editableTable(database, table);
    if ('ok' in s) return s;
    const bad = checkColumns(s, values);
    if (bad) return bad;
    const st = buildInsert(s.table.name, values);
    const res = await run(database, st);
    return { ok: true, data: { insertId: String(res.insertId ?? 0), sql: st.sql } };
  } catch (err) {
    return sqlError(err);
  }
}

export async function updateRowAction(input: UpdateRow): Promise<ActionResult<{ sql: string }>> {
  const parsed = UpdateRowSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid request');
  const { database, table, key, set, original } = parsed.data;
  try {
    const s = await editableTable(database, table);
    if ('ok' in s) return s;
    const bad = checkKey(s, key) ?? checkColumns(s, set);
    if (bad) return bad;
    // Only guard columns whose comparison is reliable
    const byName = new Map(s.columns.map((c) => [c.name, c]));
    const guards = Object.fromEntries(
      Object.entries(original).filter(([n]) => n in set && byName.has(n) && isComparable(byName.get(n)!.dataType)),
    );
    const st = buildUpdate(s.table.name, key, set, guards);
    const res = await run(database, st);
    // mysql2 sets CLIENT_FOUND_ROWS, so affectedRows counts matched rows (even if unchanged)
    if (res.affectedRows === 0) {
      const still = await withConnection(database, async (conn) => {
        const [rows] = await conn.execute<RowDataPacket[]>(
          `SELECT COUNT(*) AS n FROM ${quoteId(s.table.name)} WHERE ${Object.keys(key).map((c) => `${quoteId(c)} = ?`).join(' AND ')}`,
          Object.values(key).map(toParam),
        );
        return Number(rows[0]?.n ?? 0) > 0;
      });
      return still
        ? fail('Someone changed this row after you opened it, so nothing was saved. Close and reopen the row to see the current values.', 'CONFLICT')
        : fail('This row no longer exists. It may have been deleted.', 'GONE');
    }
    return { ok: true, data: { sql: st.sql } };
  } catch (err) {
    return sqlError(err);
  }
}

export async function deleteRowsAction(input: DeleteRows): Promise<ActionResult<{ deleted: number; sql: string }>> {
  const parsed = DeleteRowsSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid request');
  const { database, table, keys } = parsed.data;
  try {
    const s = await editableTable(database, table);
    if ('ok' in s) return s;
    for (const k of keys) {
      const bad = checkKey(s, k);
      if (bad) return bad;
    }
    // Normalize column order so every tuple lines up with the column list
    const ordered = keys.map((k) => Object.fromEntries(s.primaryKey.map((c) => [c, k[c]])));
    const st = buildDelete(s.table.name, ordered);
    const res = await run(database, st);
    return { ok: true, data: { deleted: res.affectedRows, sql: st.sql } };
  } catch (err) {
    return sqlError(err);
  }
}
