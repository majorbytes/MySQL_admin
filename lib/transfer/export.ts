import 'server-only';
import { createConnection, escape, type Connection, type RowDataPacket } from 'mysql2';
import type { ConnectionConfig } from '@/lib/db/types';
import { baseOptions } from '@/lib/db/pool-registry';
import { compileWhere } from '@/lib/explorer/rows';
import type { TableStructure } from '@/lib/explorer/types';
import { quoteId } from '@/lib/schema/ddl';
import { csvRow, type CsvValue } from './csv';
import type { ExportParams } from './types';

const MAX_INSERT_BYTES = 1024 * 1024; // well under default max_allowed_packet (16–64 MB)
const MAX_INSERT_ROWS = 1000;
const CHUNK_BYTES = 64 * 1024;

const isGenerated = (extra: string, expr: string | null) => !!expr || /\b(VIRTUAL|STORED|PERSISTENT)\b/i.test(extra);

/**
 * Export connection: GEOMETRY comes back as raw bytes so it re-inserts exactly (mysql2 would
 * otherwise parse it into {x, y} objects). JSON is already raw text via baseOptions' jsonStrings.
 */
export function openExportConnection(cfg: ConnectionConfig): Connection {
  return createConnection({
    ...baseOptions(cfg),
    typeCast(field, next) {
      if (field.type === 'GEOMETRY') return field.buffer();
      return next();
    },
  });
}

/**
 * REPEATABLE READ snapshot: every table is read as of the same moment (like mysqldump --single-transaction).
 * SQL dumps read TIMESTAMPs in UTC and say so in their header (portable across servers); CSV keeps the
 * server's own time zone, since a CSV has nowhere to record it.
 */
export async function beginSnapshot(conn: Connection, database: string, utc: boolean): Promise<string> {
  const p = conn.promise();
  await p.connect();
  if (utc) await p.query("SET time_zone = '+00:00'");
  await p.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await p.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
  await p.query('USE ??', [database]);
  const [rows] = await p.query<RowDataPacket[]>('SELECT VERSION() AS v');
  return String(rows[0]?.v ?? '');
}

async function* streamRows(conn: Connection, sql: string, values: unknown[]): AsyncGenerator<unknown[]> {
  const q = conn.query({ sql, values, rowsAsArray: true });
  for await (const row of q.stream({ highWaterMark: 500 }) as AsyncIterable<unknown>) {
    if (Array.isArray(row)) yield row;
  }
}

function selectSql(s: TableStructure, columns: string[], params: ExportParams): { sql: string; values: unknown[] } {
  const where = params.filters?.length
    ? compileWhere(params.filters, new Set(s.columns.map((c) => c.name)))
    : { sql: '', params: [] as unknown[] };
  const order = s.primaryKey.length ? ` ORDER BY ${s.primaryKey.map(quoteId).join(', ')}` : '';
  return { sql: `SELECT ${columns.map(quoteId).join(', ')} FROM ${quoteId(s.table.name)}${where.sql}${order}`, values: where.params };
}

/** Coalesce many small strings into ~64 KB pieces for efficient streaming. */
export async function* chunked(src: AsyncGenerator<string>): AsyncGenerator<string> {
  let buf = '';
  for await (const s of src) {
    buf += s;
    if (buf.length >= CHUNK_BYTES) {
      yield buf;
      buf = '';
    }
  }
  if (buf) yield buf;
}

export async function* csvExport(conn: Connection, s: TableStructure, params: ExportParams): AsyncGenerator<string> {
  if (params.bom) yield '﻿';
  const columns = s.columns.map((c) => c.name);
  yield csvRow(columns, params.delimiter, params.nullAs);
  const { sql, values } = selectSql(s, columns, params);
  for await (const row of streamRows(conn, sql, values)) {
    yield csvRow(row as CsvValue[], params.delimiter, params.nullAs);
  }
}

export async function* sqlDump(
  conn: Connection,
  database: string,
  serverVersion: string,
  structures: TableStructure[],
  params: ExportParams,
): AsyncGenerator<string> {
  const p = conn.promise();
  const tables = structures.filter((s) => s.table.kind === 'table');
  const views = structures.filter((s) => s.table.kind === 'view');

  yield [
    '-- Squeal Admin SQL dump',
    `-- Database: ${quoteId(database)}`,
    `-- Server:   ${serverVersion}`,
    `-- Created:  ${new Date().toISOString()}`,
    params.filters?.length ? `-- Filtered: ${JSON.stringify(params.filters)}` : null,
    '',
    'SET NAMES utf8mb4;',
    "SET @OLD_TIME_ZONE=@@TIME_ZONE, TIME_ZONE='+00:00';",
    'SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0;',
    'SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0;',
    // NO_AUTO_VALUE_ON_ZERO keeps id=0 rows; non-strict mode accepts zero dates. Also clears
    // NO_BACKSLASH_ESCAPES, which the backslash-escaped string literals below require.
    "SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO';",
    '',
  ]
    .filter((l) => l !== null)
    .join('\n') + '\n';

  for (const s of tables) {
    const t = quoteId(s.table.name);
    if (params.structure) {
      const [rows] = await p.query<RowDataPacket[]>(`SHOW CREATE TABLE ${t}`);
      yield `--\n-- Table structure for ${t}\n--\n\n`;
      if (params.dropTable) yield `DROP TABLE IF EXISTS ${t};\n`;
      yield `${rows[0]['Create Table']};\n\n`;
    }
    if (params.data) {
      // Generated columns can't be inserted into; they are recomputed on import
      const columns = s.columns.filter((c) => !isGenerated(c.extra, c.generationExpression)).map((c) => c.name);
      const prefix = `INSERT INTO ${t} (${columns.map(quoteId).join(', ')}) VALUES\n`;
      const { sql, values } = selectSql(s, columns, params);
      yield `--\n-- Data for ${t}\n--\n\n`;
      let tuples: string[] = [];
      let bytes = 0;
      for await (const row of streamRows(conn, sql, values)) {
        const tuple = `(${row.map((v) => escape(v as Parameters<typeof escape>[0])).join(',')})`;
        tuples.push(tuple);
        bytes += tuple.length;
        if (bytes >= MAX_INSERT_BYTES || tuples.length >= MAX_INSERT_ROWS) {
          yield prefix + tuples.join(',\n') + ';\n';
          tuples = [];
          bytes = 0;
        }
      }
      if (tuples.length) yield prefix + tuples.join(',\n') + ';\n';
      yield '\n';
    }
  }

  if (params.structure) {
    for (const s of views) {
      const v = quoteId(s.table.name);
      const [rows] = await p.query<RowDataPacket[]>(`SHOW CREATE VIEW ${v}`);
      // DEFINER would make the import fail for users without SUPER / SET_USER_ID on another server
      const ddl = String(rows[0]['Create View']).replace(/\sDEFINER=`(?:[^`]|``)*`@`(?:[^`]|``)*`/, '');
      yield `--\n-- View ${v}\n--\n\n`;
      if (params.dropTable) yield `DROP VIEW IF EXISTS ${v};\n`;
      yield `${ddl};\n\n`;
    }
  }

  // Triggers come after all data (so they don't fire on import), then routines and events.
  // Each runs under the sql_mode it was created with, and DEFINER is dropped like for views.
  const programs: { kind: 'TRIGGER' | 'PROCEDURE' | 'FUNCTION' | 'EVENT'; name: string }[] = [];
  if (params.triggers) {
    const names = new Set(tables.map((s) => s.table.name));
    const [rows] = await p.query<RowDataPacket[]>(
      'SELECT TRIGGER_NAME AS n, EVENT_OBJECT_TABLE AS t FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY EVENT_OBJECT_TABLE, ACTION_TIMING, EVENT_MANIPULATION, ACTION_ORDER',
      [database],
    );
    for (const r of rows) if (names.has(String(r.t))) programs.push({ kind: 'TRIGGER', name: String(r.n) });
  }
  if (params.routines) {
    const [rows] = await p.query<RowDataPacket[]>(
      'SELECT ROUTINE_NAME AS n, ROUTINE_TYPE AS k FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE DESC, ROUTINE_NAME',
      [database],
    );
    for (const r of rows) programs.push({ kind: String(r.k) === 'FUNCTION' ? 'FUNCTION' : 'PROCEDURE', name: String(r.n) });
  }
  if (params.events) {
    const [rows] = await p.query<RowDataPacket[]>('SELECT EVENT_NAME AS n FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ? ORDER BY EVENT_NAME', [database]);
    for (const r of rows) programs.push({ kind: 'EVENT', name: String(r.n) });
  }
  const CREATE_COL = { TRIGGER: 'SQL Original Statement', PROCEDURE: 'Create Procedure', FUNCTION: 'Create Function', EVENT: 'Create Event' };
  for (const prog of programs) {
    const n = quoteId(prog.name);
    let row: RowDataPacket | undefined;
    try {
      [[row]] = await p.query<RowDataPacket[]>(`SHOW CREATE ${prog.kind} ${n}`);
    } catch {
      row = undefined;
    }
    const create = row?.[CREATE_COL[prog.kind]];
    yield `--\n-- ${prog.kind[0]}${prog.kind.slice(1).toLowerCase()} ${n}\n--\n\n`;
    if (create == null) {
      yield `-- Skipped: the server doesn't show you this ${prog.kind.toLowerCase()}'s definition.\n\n`;
      continue;
    }
    const ddl = String(create)
      .replace(/(^|\s)DEFINER=`(?:[^`]|``)*`@`(?:[^`]|``)*`\s*/, '$1')
      .trim()
      .replace(/;\s*$/, '');
    // NO_AUTO_CREATE_USER is gone in MySQL 8 and would make the SET fail there; it only affects GRANT
    const mode = String(row?.sql_mode ?? '').split(',').filter((m) => m && m !== 'NO_AUTO_CREATE_USER').join(',');
    if (params.dropTable) yield `DROP ${prog.kind} IF EXISTS ${n};\n`;
    yield `SET SESSION SQL_MODE=${escape(mode)};\nDELIMITER ;;\n${ddl};;\nDELIMITER ;\nSET SESSION SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n\n`;
  }

  yield [
    'SET SQL_MODE=@OLD_SQL_MODE;',
    'SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS;',
    'SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS;',
    'SET TIME_ZONE=@OLD_TIME_ZONE;',
    '',
    '-- Dump completed',
    '',
  ].join('\n');
}

/* ---------------- JSON ---------------- */

const SAFE_INT = /^-?\d{1,15}$/;

/** One JSON value per cell: numbers stay numbers when exact, DECIMAL stays a string, JSON columns are embedded. */
function jsonValue(v: unknown, dataType: string): string {
  if (v === null || v === undefined) return 'null';
  if (Buffer.isBuffer(v)) return JSON.stringify(`0x${v.toString('hex')}`);
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  const s = String(v);
  const t = dataType.toLowerCase();
  if (t === 'json') {
    try {
      JSON.parse(s);
      return s;
    } catch {
      return JSON.stringify(s);
    }
  }
  if (/^(tinyint|smallint|mediumint|int|integer|bigint|year)$/.test(t) && SAFE_INT.test(s)) return s;
  return JSON.stringify(s);
}

async function* jsonRows(conn: Connection, s: TableStructure, params: ExportParams, indent: string): AsyncGenerator<string> {
  const columns = s.columns.map((c) => c.name);
  const keys = columns.map((c) => JSON.stringify(c));
  const { sql, values } = selectSql(s, columns, params);
  let first = true;
  yield '[';
  for await (const row of streamRows(conn, sql, values)) {
    yield `${first ? '' : ','}\n${indent}  {${row.map((v, i) => `${keys[i]}: ${jsonValue(v, s.columns[i].dataType)}`).join(', ')}}`;
    first = false;
  }
  yield first ? ']' : `\n${indent}]`;
}

/**
 * JSON export. One table: an array of row objects. Several: {"database", "exported", "tables": {name: [rows]}}.
 * Binary values are "0x…" hex (as in CSV), DECIMAL and very large integers are strings so no digit is lost.
 */
export async function* jsonExport(conn: Connection, database: string, structures: TableStructure[], params: ExportParams): AsyncGenerator<string> {
  if (structures.length === 1) {
    yield* jsonRows(conn, structures[0], params, '');
    yield '\n';
    return;
  }
  yield `{\n  "database": ${JSON.stringify(database)},\n  "exported": ${JSON.stringify(new Date().toISOString())},\n  "tables": {`;
  for (let i = 0; i < structures.length; i++) {
    yield `${i ? ',' : ''}\n    ${JSON.stringify(structures[i].table.name)}: `;
    yield* jsonRows(conn, structures[i], params, '    ');
  }
  yield '\n  }\n}\n';
}

/* ---------------- Excel ---------------- */

/** Excel workbook: one sheet per table (views included), header row in bold, frozen. */
export async function* xlsxExport(conn: Connection, structures: TableStructure[], params: ExportParams): AsyncGenerator<Uint8Array> {
  const { XlsxWriter, xlsxKind } = await import('./xlsx');
  const w = new XlsxWriter();
  for (const s of structures) {
    w.nextTable();
    w.startSheet(s.table.name, s.columns.map((c) => ({ name: c.name, kind: xlsxKind(c.dataType) })));
    const { sql, values } = selectSql(s, s.columns.map((c) => c.name), params);
    let n = 0;
    for await (const row of streamRows(conn, sql, values)) {
      w.writeRow(row);
      if (++n % 500 === 0) for (const c of w.drain()) yield c;
    }
    for (const c of w.drain()) yield c;
  }
  w.finish();
  for (const c of w.drain()) yield c;
}
