import type { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getSession, poolId } from '@/lib/auth/session';
import { listDatabases } from '@/lib/db/connection';
import { getTableStructure, listTables } from '@/lib/explorer/metadata';
import type { TableStructure } from '@/lib/explorer/types';
import { attachment, jsonError } from '@/lib/http';
import { cancelQuery, registerQuery, unregisterQuery } from '@/lib/query/registry';
import { beginSnapshot, chunked, csvExport, jsonExport, openExportConnection, sqlDump, xlsxExport } from '@/lib/transfer/export';
import { ExportParamsSchema } from '@/lib/transfer/types';

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

export async function GET(req: NextRequest) {
  const cfg = await getSession();
  if (!cfg) return jsonError('Not connected', 401, 'UNAUTHENTICATED');

  const parsed = ExportParamsSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? 'Invalid export options', 400);
  const params = parsed.data;

  if (!(await listDatabases()).includes(params.database)) return jsonError('Database not found', 404);

  // Resolve tables (default: every table and view)
  const names = params.tables ?? (await listTables(params.database)).map((t) => t.name);
  if (names.length === 0) return jsonError('Nothing to export', 400);
  if (params.format === 'csv' && names.length !== 1) return jsonError('CSV export needs exactly one table', 400);
  if (params.filters?.length && names.length !== 1) return jsonError('Filters apply to single-table exports only', 400);

  const structures: TableStructure[] = [];
  for (const n of names) {
    const s = await getTableStructure(params.database, n);
    if (!s) return jsonError(`Table "${n}" not found`, 404);
    structures.push(s);
  }

  const exportId = randomUUID();
  const conn = openExportConnection(cfg);
  let serverVersion: string;
  try {
    serverVersion = await beginSnapshot(conn, params.database, params.format === 'sql');
  } catch (err) {
    conn.destroy();
    return jsonError((err as { sqlMessage?: string }).sqlMessage ?? 'Could not start export', 500);
  }
  registerQuery(exportId, { ownerPoolId: poolId(cfg), cfg, threadId: conn.threadId, cancelled: false, timedOut: false, startedAt: Date.now() });

  // Excel is already a zip: compressing it again gains nothing
  if (params.format === 'xlsx') params.gzip = false;
  const iter: AsyncGenerator<string | Uint8Array> =
    params.format === 'xlsx'
      ? xlsxExport(conn, structures, params)
      : chunked(
          params.format === 'csv'
            ? csvExport(conn, structures[0], params)
            : params.format === 'json'
              ? jsonExport(conn, params.database, structures, params)
              : sqlDump(conn, params.database, serverVersion, structures, params),
        );
  const enc = new TextEncoder();
  const cleanup = () => {
    unregisterQuery(exportId);
    conn.destroy();
  };

  let body: ReadableStream<Uint8Array> = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await iter.next();
        if (done) {
          cleanup();
          controller.close();
        } else {
          controller.enqueue(typeof value === 'string' ? enc.encode(value) : value);
        }
      } catch (err) {
        // Headers are already sent: fail the download so a truncated file is never mistaken for a complete one
        console.error('[export]', err);
        cleanup();
        controller.error(err);
      }
    },
    async cancel() {
      await cancelQuery(exportId); // client aborted the download: stop the server-side SELECT
      cleanup();
      await iter.return(undefined);
    },
  });
  if (params.gzip) body = body.pipeThrough(new CompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>);

  const base = names.length === 1 ? `${params.database}-${names[0]}` : params.database;
  const ext = `.${params.format}${params.gzip ? '.gz' : ''}`;
  const TYPES = {
    sql: 'application/sql; charset=utf-8',
    csv: 'text/csv; charset=utf-8',
    json: 'application/json; charset=utf-8',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  return new Response(body, {
    headers: {
      'Content-Type': params.gzip ? 'application/gzip' : TYPES[params.format],
      'Content-Disposition': attachment(`${base}-${stamp()}${ext}`),
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    },
  });
}
