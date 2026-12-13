'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cancelQueryAction } from '@/app/actions/query';
import { uuid } from '@/lib/query/client-utils';
import type { CellValue, ColumnMeta, QueryEvent } from '@/lib/query/types';

export interface StatementResult {
  index: number;
  /** Result set number within the statement (a CALL can return several); 0 for the first. */
  set: number;
  sql: string;
  status: 'running' | 'resultset' | 'ok' | 'error';
  columns?: ColumnMeta[];
  rows: CellValue[][];
  rowCount?: number;
  truncated?: boolean;
  elapsedMs?: number;
  ok?: { affectedRows: number; insertId: string; changedRows?: number; warningCount: number; info: string };
  error?: { code: string; errno?: number; sqlState?: string; message: string };
}

export type RunStatus = 'idle' | 'running' | 'done' | 'cancelled' | 'failed';

export interface RunState {
  status: RunStatus;
  queryId: string | null;
  statements: StatementResult[];
  error: string | null; // request-level / connection-level failure
  startedAt: number | null;
  elapsedMs: number | null;
}

export interface RunOptions {
  database: string | null;
  readOnly: boolean;
  maxRows: number;
  timeoutMs: number;
  stopOnError: boolean;
}

const IDLE: RunState = { status: 'idle', queryId: null, statements: [], error: null, startedAt: null, elapsedMs: null };

export function useQueryRunner() {
  const [state, setState] = useState<RunState>(IDLE);
  // Events arrive faster than React should render; mutate a live copy and flush once per frame.
  const live = useRef<RunState>(IDLE);
  const abortRef = useRef<AbortController | null>(null);
  const frame = useRef<number | null>(null);

  const flush = useCallback(() => {
    if (frame.current != null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const s = live.current;
    setState({ ...s, statements: s.statements.map((x) => ({ ...x })) });
  }, []);

  const schedule = useCallback(() => {
    if (frame.current == null) frame.current = requestAnimationFrame(flush);
  }, [flush]);

  useEffect(
    () => () => {
      abortRef.current?.abort(); // leaving the page cancels the query server-side
      if (frame.current != null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const apply = (e: QueryEvent) => {
    const s = live.current;
    const find = (i: number, set = 0) => s.statements.find((x) => x.index === i && x.set === set);
    // Result set 2, 3… of a CALL becomes its own block right after the previous one
    const findOrAddSet = (i: number, set = 0) => {
      const hit = find(i, set);
      if (hit || set === 0) return hit;
      const first = find(i, 0);
      if (!first) return undefined;
      const st: StatementResult = { index: i, set, sql: `${first.sql}  -- result set ${set + 1}`, status: 'running', rows: [] };
      const at = s.statements.findLastIndex((x) => x.index === i) + 1;
      s.statements.splice(at, 0, st);
      return st;
    };
    switch (e.type) {
      case 'statement':
        s.statements.push({ index: e.index, set: 0, sql: e.sql, status: 'running', rows: [] });
        break;
      case 'columns': {
        const st = findOrAddSet(e.index, e.set);
        if (st) st.columns = e.columns;
        break;
      }
      case 'rows': {
        const st = find(e.index, e.set);
        if (st) for (const r of e.rows) st.rows.push(r);
        break;
      }
      case 'resultset': {
        const st = find(e.index, e.set);
        if (st) Object.assign(st, { status: 'resultset', rowCount: e.rowCount, truncated: e.truncated, elapsedMs: e.elapsedMs });
        break;
      }
      case 'ok': {
        const st = find(e.index);
        if (st) {
          st.status = 'ok';
          st.elapsedMs = e.elapsedMs;
          st.ok = { affectedRows: e.affectedRows, insertId: e.insertId, changedRows: e.changedRows, warningCount: e.warningCount, info: e.info };
        }
        break;
      }
      case 'error': {
        if (e.index < 0) {
          s.error = e.message;
          s.status = 'failed';
          break;
        }
        const st = find(e.index);
        if (!st) {
          if (e.code === 'CANCELLED') s.status = 'cancelled'; // cancelled between statements
          break;
        }
        st.status = 'error';
        st.elapsedMs = e.elapsedMs;
        st.error = { code: e.code, errno: e.errno, sqlState: e.sqlState, message: e.message };
        break;
      }
      case 'end':
        s.elapsedMs = e.elapsedMs;
        if (s.status === 'running') s.status = e.cancelled ? 'cancelled' : 'done';
        break;
      case 'start':
      case 'heartbeat':
        break;
    }
  };

  const run = useCallback(
    async (sql: string, opts: RunOptions) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      const queryId = uuid();
      live.current = { status: 'running', queryId, statements: [], error: null, startedAt: Date.now(), elapsedMs: null };
      flush();

      try {
        const res = await fetch('/api/query', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ queryId, sql, ...opts }),
          signal: ac.signal,
        });
        if (!res.ok || !res.body) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          live.current = { ...live.current, status: 'failed', error: body.error ?? `Request failed (${res.status})` };
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (line) apply(JSON.parse(line) as QueryEvent);
          }
          schedule();
        }
        if (live.current.status === 'running') {
          // Stream closed without an "end" event (server restart, proxy cut the connection)
          live.current = { ...live.current, status: 'failed', error: 'Connection to the server was lost before the query finished.' };
        }
      } catch (err) {
        if (ac.signal.aborted) {
          if (live.current.status === 'running') live.current.status = 'cancelled';
        } else {
          live.current = { ...live.current, status: 'failed', error: (err as Error).message || 'Network error' };
        }
      } finally {
        if (abortRef.current === ac) abortRef.current = null;
        if (live.current.startedAt && live.current.elapsedMs == null) {
          live.current.elapsedMs = Date.now() - live.current.startedAt;
        }
        flush();
      }
    },
    [flush, schedule],
  );

  const cancel = useCallback(async () => {
    const { queryId, status } = live.current;
    if (!queryId || status !== 'running') return;
    // Preferred: KILL QUERY server-side, then let the stream report it. Fallback: drop the connection.
    const res = await cancelQueryAction(queryId).catch(() => null);
    if (!res?.ok || !res.data.cancelled) abortRef.current?.abort();
  }, []);

  const clear = useCallback(() => {
    if (live.current.status === 'running') return;
    live.current = IDLE;
    flush();
  }, [flush]);

  return { state, run, cancel, clear };
}
