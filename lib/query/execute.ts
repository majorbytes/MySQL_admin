import 'server-only';
import { createConnection, type Connection, type FieldPacket, type ResultSetHeader } from 'mysql2';
import type { ConnectionConfig } from '@/lib/db/types';
import { baseOptions } from '@/lib/db/pool-registry';
import { registerQuery, unregisterQuery, killQuery, type RunningQuery } from './registry';
import { serializeCell, toColumnMeta } from './serialize';
import type { CellValue, QueryEvent } from './types';

const BATCH = 200;
/** Rows buffered from the socket before it is paused, and the level at which it resumes. */
const QUEUE_HIGH = 2000;
const QUEUE_LOW = 200;
const ER_QUERY_INTERRUPTED = 1317;

export interface RunOptions {
  queryId: string;
  cfg: ConnectionConfig;
  ownerPoolId: string;
  database: string | null;
  statements: string[];
  readOnly: boolean;
  maxRows: number;
  timeoutMs: number;
  stopOnError: boolean;
}

function toErrorEvent(
  index: number,
  err: unknown,
  r: RunningQuery,
  timeoutMs: number,
  elapsedMs?: number,
): QueryEvent {
  const e = err as { code?: string; errno?: number; sqlState?: string; sqlMessage?: string; message?: string };
  if (e.errno === ER_QUERY_INTERRUPTED && r.timedOut) {
    return {
      type: 'error',
      index,
      code: 'TIMEOUT',
      errno: e.errno,
      message: `Statement exceeded ${timeoutMs / 1000}s and was killed.`,
      elapsedMs,
    };
  }
  if (e.errno === ER_QUERY_INTERRUPTED && r.cancelled) {
    return { type: 'error', index, code: 'CANCELLED', errno: e.errno, message: 'Cancelled by user.', elapsedMs };
  }
  return {
    type: 'error',
    index,
    code: e.code ?? 'UNKNOWN',
    errno: e.errno,
    sqlState: e.sqlState,
    message: e.sqlMessage ?? e.message ?? 'Query failed',
    elapsedMs,
  };
}

export async function* runBatch(o: RunOptions): AsyncGenerator<QueryEvent, void, undefined> {
  const t0 = performance.now();
  const entry = registerQuery(o.queryId, {
    ownerPoolId: o.ownerPoolId,
    cfg: o.cfg,
    threadId: null,
    cancelled: false,
    timedOut: false,
    startedAt: Date.now(),
  });
  let conn: Connection | undefined; // callback API: needed for .query().stream()

  try {
    yield { type: 'start', queryId: o.queryId, statements: o.statements.length };

    // Dedicated connection: session state from raw SQL never leaks into the pool
    try {
      conn = createConnection(baseOptions(o.cfg));
      const p = conn.promise();
      await p.connect();
      entry.threadId = conn.threadId;
      if (o.readOnly) await p.query('SET SESSION TRANSACTION READ ONLY');
      if (o.database) await p.query('USE ??', [o.database]);
    } catch (err) {
      yield toErrorEvent(-1, err, entry, o.timeoutMs);
      return;
    }

    for (let index = 0; index < o.statements.length; index++) {
      if (entry.cancelled) {
        yield { type: 'error', index, code: 'CANCELLED', message: 'Cancelled by user.' };
        break;
      }
      const sql = o.statements[index];
      yield { type: 'statement', index, sql: sql.length > 500 ? `${sql.slice(0, 500)}…` : sql };

      const started = performance.now();
      const elapsed = () => Math.round(performance.now() - started);
      entry.timedOut = false;
      const timer = setTimeout(() => {
        entry.timedOut = true;
        void killQuery(entry);
      }, o.timeoutMs);

      try {
        // Events (not .stream()) so each result set of a CALL keeps its own columns: mysql2 emits
        // 'fields' once per set, in order with that set's rows. A small queue + pause/resume keeps
        // backpressure (the socket stops being read while the client is slow).
        const q = conn.query({ sql, rowsAsArray: true });
        const c = conn;
        type Item =
          | { kind: 'fields'; fields: FieldPacket[] }
          | { kind: 'row'; row: unknown[] }
          | { kind: 'header'; header: ResultSetHeader }
          | { kind: 'error'; err: unknown }
          | { kind: 'end' };
        const queue: Item[] = [];
        let wake: (() => void) | null = null;
        let paused = false;
        const push = (it: Item) => {
          queue.push(it);
          if (queue.length >= QUEUE_HIGH && !paused) {
            paused = true;
            c.pause();
          }
          const w = wake;
          wake = null;
          w?.();
        };
        q.on('fields', (f?: FieldPacket[]) => f && push({ kind: 'fields', fields: f }));
        q.on('result', (r: unknown) => push(Array.isArray(r) ? { kind: 'row', row: r } : { kind: 'header', header: r as ResultSetHeader }));
        q.on('error', (err: unknown) => push({ kind: 'error', err }));
        q.on('end', () => push({ kind: 'end' }));

        let set = -1;
        let header: ResultSetHeader | undefined;
        let rowCount = 0;
        let batch: CellValue[][] = [];
        const finishSet = (): QueryEvent[] => {
          const out: QueryEvent[] = [];
          if (set < 0) return out;
          if (batch.length) out.push({ type: 'rows', index, set, rows: batch });
          out.push({ type: 'resultset', index, set, rowCount, truncated: rowCount > o.maxRows, elapsedMs: elapsed() });
          batch = [];
          rowCount = 0;
          return out;
        };

        for (;;) {
          if (!queue.length) {
            await new Promise<void>((r) => (wake = r));
            continue;
          }
          const it = queue.shift()!;
          if (paused && queue.length <= QUEUE_LOW) {
            paused = false;
            c.resume();
          }
          if (it.kind === 'error') throw it.err;
          if (it.kind === 'end') break;
          if (it.kind === 'header') {
            header = it.header;
            continue;
          }
          if (it.kind === 'fields') {
            for (const e of finishSet()) yield e;
            set++;
            yield { type: 'columns', index, set, columns: toColumnMeta(it.fields) };
            continue;
          }
          rowCount++;
          if (rowCount <= o.maxRows) {
            batch.push(it.row.map(serializeCell));
            if (batch.length >= BATCH) {
              yield { type: 'rows', index, set, rows: batch };
              batch = [];
            }
          }
          // beyond maxRows: keep draining (to count + keep session usable); timeout still applies
        }

        if (set >= 0) {
          for (const e of finishSet()) yield e;
        } else if (header) {
          yield {
            type: 'ok',
            index,
            affectedRows: header.affectedRows,
            insertId: String(header.insertId ?? 0),
            changedRows: (header as { changedRows?: number }).changedRows,
            warningCount: (header as { warningStatus?: number }).warningStatus ?? 0,
            info: header.info ?? '',
            elapsedMs: elapsed(),
          };
        }
      } catch (err) {
        yield toErrorEvent(index, err, entry, o.timeoutMs, elapsed());
        if (o.stopOnError || entry.cancelled) break;
      } finally {
        clearTimeout(timer);
      }
    }

    yield { type: 'end', elapsedMs: Math.round(performance.now() - t0), cancelled: entry.cancelled };
  } finally {
    unregisterQuery(o.queryId);
    conn?.destroy(); // never reuse: may hold locks/txn/temp tables
  }
}
