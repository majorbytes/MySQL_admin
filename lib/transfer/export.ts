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
    '-- MySQL Admin SQL dump',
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
