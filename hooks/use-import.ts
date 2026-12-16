'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cancelQueryAction } from '@/app/actions/query';
import type { ImportEvent, ImportRunInput } from '@/lib/transfer/types';

export type ImportPhase = 'idle' | 'uploading' | 'importing' | 'done' | 'failed' | 'cancelled';

export interface ImportState {
  phase: ImportPhase;
  uploaded: number; // bytes sent
  fileSize: number;
  bytesRead: number; // bytes of the file processed by the server
  statements: number;
  rows: number;
  errors: { message: string; line?: number; sql?: string }[];
  errorCount: number;
  rolledBack: boolean;
  elapsedMs: number | null;
  fatal: string | null; // upload/request-level failure
  created: string | null; // table created for this import
  dropped: boolean; // ...and removed again because the import failed
}

const INITIAL: ImportState = {
  phase: 'idle', uploaded: 0, fileSize: 0, bytesRead: 0, statements: 0, rows: 0,
  errors: [], errorCount: 0, rolledBack: false, elapsedMs: null, fatal: null, created: null, dropped: false,
};

/** Sends a file to /api/import/upload (XHR, for progress) and resolves with its upload id. */
export function uploadFile(file: File, onProgress: (loaded: number) => void, onXhr?: (x: XMLHttpRequest | null) => void) {
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onXhr?.(xhr);
    xhr.open('POST', `/api/import/upload?name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      const body = (() => {
        try {
          return JSON.parse(xhr.responseText) as { uploadId?: string; error?: string };
        } catch {
          return {} as { uploadId?: string; error?: string };
        }
      })();
      onXhr?.(null); // upload finished: Cancel must now target the import, not this request
      if (xhr.status >= 200 && xhr.status < 300 && body.uploadId) resolve(body.uploadId);
      else reject(new Error(body.error ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed: network error'));
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'));
    xhr.send(file);
  });
}

type RunOptions = DistributiveOmit<ImportRunInput, 'uploadId'>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Upload (XHR, for progress events) → run (fetch, NDJSON progress stream). */
export function useImport() {
  const [state, setState] = useState<ImportState>(INITIAL);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const uploadIdRef = useRef<string | null>(null);
  const update = useCallback(
    (patch: Partial<ImportState> | ((s: ImportState) => Partial<ImportState>)) =>
      setState((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })),
    [],
  );

  useEffect(
    () => () => {
      xhrRef.current?.abort();
      abortRef.current?.abort();
    },
    [],
  );

  /** Uploads `file` (unless `existingUploadId` is given: it was uploaded already, e.g. to analyze it) and runs the import. */
  const start = useCallback(async (file: File, options: RunOptions, existingUploadId?: string) => {
    const upload = (f: File) => uploadFile(f, (loaded) => update({ uploaded: loaded }), (x) => (xhrRef.current = x));

    setState({ ...INITIAL, phase: 'uploading', fileSize: file.size });
    try {
      const uploadId = existingUploadId ?? (await upload(file));
      uploadIdRef.current = uploadId;
      update({ phase: 'importing', uploaded: file.size });

      const ac = new AbortController();
      abortRef.current = ac;
      const res = await fetch('/api/import/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...options, uploadId }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Import failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line) as ImportEvent;
          if (e.type === 'progress') update({ bytesRead: e.bytesRead, statements: e.statements, rows: e.rows });
          else if (e.type === 'error') update((s) => ({ errors: s.errors.length < 100 ? [...s.errors, e] : s.errors, errorCount: s.errorCount + 1 }));
          else if (e.type === 'created') update({ created: e.table });
          else if (e.type === 'dropped') update({ dropped: true });
          else if (e.type === 'done') {
            finished = true;
            update({
              phase: e.cancelled ? 'cancelled' : e.errors > 0 && (e.rolledBack || e.rows === 0) ? 'failed' : 'done',
              statements: e.statements, rows: e.rows, errorCount: e.errors, rolledBack: e.rolledBack, elapsedMs: e.elapsedMs,
            });
          }
        }
      }
      if (!finished) throw new Error('The connection to the server was lost before the import finished.');
    } catch (err) {
      if ((err as Error).name === 'AbortError') update({ phase: 'cancelled' });
      else update({ phase: 'failed', fatal: (err as Error).message });
    } finally {
      xhrRef.current = null;
      abortRef.current = null;
      uploadIdRef.current = null;
    }
  }, [update]);

  const cancel = useCallback(async () => {
    if (xhrRef.current) {
      xhrRef.current.abort();
      return;
    }
    // Ask the server to stop (it rolls back atomic CSV imports and reports back); drop the stream if that fails
    const id = uploadIdRef.current;
    const res = id ? await cancelQueryAction(id).catch(() => null) : null;
    if (!res?.ok || !res.data.cancelled) abortRef.current?.abort();
  }, []);

  const reset = useCallback(() => setState(INITIAL), []);

  return { state, start, cancel, reset };
}
