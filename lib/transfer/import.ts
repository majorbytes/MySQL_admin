import 'server-only';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { createConnection, type Connection, type ResultSetHeader } from 'mysql2';
import type { ConnectionConfig } from '@/lib/db/types';
import { baseOptions } from '@/lib/db/pool-registry';
import { registerQuery, unregisterQuery, type RunningQuery } from '@/lib/query/registry';
import { quoteId } from '@/lib/schema/ddl';
import { CsvParser } from './csv';
import { StatementSplitter } from './sql-splitter';
import { applyTransform } from './infer';
import type { ImportEvent, ImportRun } from './types';

const PROGRESS_EVERY_MS = 250;
const CSV_BATCH_ROWS = 500;
const MAX_REPORTED_ERRORS = 100;

interface Common {
  importId: string;
  cfg: ConnectionConfig;
  owner: string;
  file: { path: string; size: number };
}

async function isGzip(path: string): Promise<boolean> {
  const fh = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(2), 0, 2, 0);
    return bytesRead === 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  } finally {
    await fh.close();
  }
}

/**
 * Yields decoded text chunks of the (optionally gzipped) upload, with the span of the file
 * each chunk came from, so progress reflects what has been executed, not what was read ahead.
 */
export async function* readText(path: string): AsyncGenerator<{ text: string; start: number; end: number }> {
  const raw = createReadStream(path, { highWaterMark: 64 * 1024 });
  const gz = await isGzip(path);
  const source = gz ? raw.pipe(createGunzip()) : raw;
  const decoder = new TextDecoder('utf-8');
  let pos = 0;
  try {
    for await (const chunk of source as AsyncIterable<Buffer>) {
      // gzip: compressed bytes consumed so far (approximate); plain: exact byte offsets
      const end = gz ? Math.max(pos, raw.bytesRead) : pos + chunk.length;
      yield { text: decoder.decode(chunk, { stream: true }), start: pos, end };
      pos = end;
    }
    const tail = decoder.decode();
    if (tail) yield { text: tail, start: pos, end: pos };
  } finally {
    raw.destroy();
  }
}

async function connect(o: Common, database: string): Promise<{ conn: Connection; entry: RunningQuery }> {
  const conn = createConnection(baseOptions(o.cfg));
  const p = conn.promise();
  await p.connect();
  const entry = registerQuery(o.importId, {
    ownerPoolId: o.owner,
    cfg: o.cfg,
    threadId: conn.threadId,
    cancelled: false,
    timedOut: false,
    startedAt: Date.now(),
  });
  await p.query('USE ??', [database]);
  return { conn, entry };
}

const errorMessage = (err: unknown) => {
  const e = err as { errno?: number; sqlMessage?: string; message?: string };
  return e.sqlMessage ? `ERROR ${e.errno}: ${e.sqlMessage}` : (e.message ?? 'Import failed');
};

export async function* runSqlImport(o: Common & Extract<ImportRun, { kind: 'sql' }>): AsyncGenerator<ImportEvent> {
  const t0 = Date.now();
  let statements = 0;
  let rows = 0;
  let errors = 0;
  let bytesRead = 0;
  let last = 0;
  let conn: Connection | undefined;
  let entry: RunningQuery | undefined;

  try {
    try {
      ({ conn, entry } = await connect(o, o.database));
    } catch (err) {
      yield { type: 'error', message: errorMessage(err) };
      yield { type: 'done', statements, rows, errors: 1, elapsedMs: Date.now() - t0, cancelled: false, rolledBack: false };
      return;
    }
    const p = conn.promise();
    const splitter = new StatementSplitter();
    let stop = false;

    const run = async function* (batch: { sql: string; line: number }[], span?: { start: number; end: number }): AsyncGenerator<ImportEvent> {
      for (const [k, st] of batch.entries()) {
        if (span) bytesRead = Math.round(span.start + ((span.end - span.start) * (k + 1)) / batch.length);
        if (stop || entry!.cancelled) return;
        try {
          const [res] = await p.query(st.sql);
          statements++;
          if (!Array.isArray(res)) rows += (res as ResultSetHeader).affectedRows ?? 0;
        } catch (err) {
          errors++;
          if (entry!.cancelled) return;
          if (errors <= MAX_REPORTED_ERRORS) {
            yield { type: 'error', message: errorMessage(err), line: st.line, sql: st.sql.slice(0, 300) };
          }
          if (o.stopOnError) stop = true;
        }
        if (Date.now() - last > PROGRESS_EVERY_MS) {
          last = Date.now();
          yield { type: 'progress', bytesRead, totalBytes: o.file.size, statements, rows };
        }
      }
    };

    try {
      for await (const chunk of readText(o.file.path)) {
        const batch = splitter.push(chunk.text);
        if (!batch.length) bytesRead = chunk.end;
        yield* run(batch, chunk);
        if (stop || entry!.cancelled) break;
      }
      if (!stop && !entry!.cancelled) yield* run(splitter.end(), { start: bytesRead, end: o.file.size });
    } catch (err) {
      errors++;
      yield { type: 'error', message: errorMessage(err) }; // splitter / gzip / read errors
    }

    yield { type: 'progress', bytesRead, totalBytes: o.file.size, statements, rows };
    yield { type: 'done', statements, rows, errors, elapsedMs: Date.now() - t0, cancelled: !!entry?.cancelled, rolledBack: false };
  } finally {
    unregisterQuery(o.importId);
    conn?.destroy();
  }
}

export { isBinaryType } from '@/lib/rows/column-kinds';

const HEX = /^0x([0-9a-f]{2})*$/i;

export async function* runCsvImport(
  o: Common & Extract<ImportRun, { kind: 'csv' }> & { binaryColumns: Set<string>; createSql?: string },
): AsyncGenerator<ImportEvent> {
  const t0 = Date.now();
  let rows = 0;
  let errors = 0;
  let bytesRead = 0;
  let last = 0;
  let rolledBack = false;
  let created = false;
  let conn: Connection | undefined;
  let entry: RunningQuery | undefined;

  const targets = o.mapping
    .map((m, i) => ({ col: m, i, binary: !!m && o.binaryColumns.has(m), transform: o.transforms?.[i] ?? null }))
    .filter((x): x is { col: string; i: number; binary: boolean; transform: (typeof x)['transform'] } => !!x.col);
  const verb = o.onDuplicate === 'replace' ? 'REPLACE' : o.onDuplicate === 'ignore' ? 'INSERT IGNORE' : 'INSERT';
  const insertSql = `${verb} INTO ${quoteId(o.table)} (${targets.map((t) => quoteId(t.col)).join(', ')}) VALUES ?`;

  try {
    try {
      ({ conn, entry } = await connect(o, o.database));
    } catch (err) {
      yield { type: 'error', message: errorMessage(err) };
      yield { type: 'done', statements: 0, rows, errors: 1, elapsedMs: Date.now() - t0, cancelled: false, rolledBack };
      return;
    }
    const p = conn.promise();
    if (o.createSql) {
      try {
        await p.query(o.createSql);
        created = true;
        yield { type: 'created', table: o.table, sql: o.createSql };
      } catch (err) {
        yield { type: 'error', message: errorMessage(err), sql: o.createSql };
        yield { type: 'done', statements: 0, rows, errors: 1, elapsedMs: Date.now() - t0, cancelled: false, rolledBack };
        return;
      }
    }
    if (o.atomic) await p.query('START TRANSACTION');

    const parser = new CsvParser(o.delimiter, o.nullMarker);
    let skipHeader = o.hasHeader;
    let batch: (string | Buffer | null)[][] = [];
    let batchLines: number[] = [];
    let failed = false;

    const flush = async (): Promise<ImportEvent | null> => {
      if (!batch.length) return null;
      try {
        await p.query(insertSql, [batch]);
        rows += batch.length;
        batch = [];
        batchLines = [];
        return null;
      } catch (err) {
        failed = true;
        errors++;
        // MySQL reports the failing row within the multi-row INSERT as "at row N"
        const rowInBatch = Number(/at row (\d+)/.exec((err as { sqlMessage?: string }).sqlMessage ?? '')?.[1]);
        const line = batchLines[rowInBatch - 1] ?? batchLines[0];
        return { type: 'error', message: errorMessage(err).replace(/ at row \d+$/, ''), line };
      }
    };

    const take = async function* (parsed: (string | null)[][], lines: number[]): AsyncGenerator<ImportEvent> {
      for (const [k, row] of parsed.entries()) {
        if (skipHeader) {
          skipHeader = false;
          continue;
        }
        if (row.length !== o.mapping.length) {
          failed = true;
          errors++;
          yield { type: 'error', message: `This row has ${row.length} fields; expected ${o.mapping.length}. Check the delimiter and quoting.`, line: lines[k] };
          return;
        }
        batchLines.push(lines[k]);
        batch.push(
          targets.map((t) => {
            const v = t.transform ? applyTransform(row[t.i], t.transform) : row[t.i];
            return t.binary && v !== null && HEX.test(v) ? Buffer.from(v.slice(2), 'hex') : v;
          }),
        );
        if (batch.length >= CSV_BATCH_ROWS) {
          const e = await flush();
          if (e) {
            yield e;
            return;
          }
        }
      }
    };

    try {
      for await (const chunk of readText(o.file.path)) {
        bytesRead = chunk.end;
        yield* take(parser.push(chunk.text), parser.lastLines);
        if (failed || entry!.cancelled) break;
        if (Date.now() - last > PROGRESS_EVERY_MS) {
          last = Date.now();
          yield { type: 'progress', bytesRead, totalBytes: o.file.size, statements: 0, rows };
        }
      }
      if (!failed && !entry!.cancelled) {
        yield* take(parser.end(), parser.lastLines);
        if (!failed) {
          const e = await flush();
          if (e) yield e;
        }
      }
    } catch (err) {
      failed = true;
      errors++;
      yield { type: 'error', message: errorMessage(err) };
    }

    const cancelled = !!entry?.cancelled;
    if (o.atomic) {
      if (failed || cancelled) {
        await p.query('ROLLBACK').catch(() => {});
        rolledBack = true;
        rows = 0;
      } else {
        await p.query('COMMIT');
      }
    }
    // A table created for this import goes again if the data didn't make it in (when asked to)
    if (created && o.dropOnFailure && (failed || cancelled)) {
      try {
        await p.query(`DROP TABLE ${quoteId(o.table)}`);
        rows = 0;
        yield { type: 'dropped', table: o.table };
      } catch (err) {
        yield { type: 'error', message: `The new table could not be removed: ${errorMessage(err)}` };
      }
    }
    yield { type: 'progress', bytesRead, totalBytes: o.file.size, statements: 0, rows };
    yield { type: 'done', statements: 0, rows, errors, elapsedMs: Date.now() - t0, cancelled, rolledBack };
  } finally {
    unregisterQuery(o.importId);
    conn?.destroy();
  }
}
