import type { NextRequest } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { getSession } from '@/lib/auth/session';
import { listDatabases, withConnection } from '@/lib/db/connection';
import { getTableStructure } from '@/lib/explorer/metadata';
import { jsonError } from '@/lib/http';
import { sniff } from '@/lib/blob/sniff';
import { isBinaryType } from '@/lib/rows/column-kinds';
import { WireValueSchema } from '@/lib/rows/types';
import { quoteId } from '@/lib/schema/ddl';

const MAX_BYTES = 64 * 1024 * 1024;

const ParamsSchema = z.object({
  db: z.string().min(1).max(64),
  table: z.string().min(1).max(64),
  column: z.string().min(1).max(64),
  key: z.string().max(10_000).transform((s, ctx) => {
    try {
      return z.record(z.string(), WireValueSchema).parse(JSON.parse(s));
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid row key' });
      return z.NEVER;
    }
  }),
  inline: z.string().optional(),
});

/**
 * Downloads one BLOB / BINARY value, identified by the row's primary key (like the row editor).
 * Raster images can be shown inline; everything else is sent as an attachment, sandboxed.
 */
export async function GET(req: NextRequest) {
  const cfg = await getSession();
  if (!cfg) return jsonError('Not connected', 401, 'UNAUTHENTICATED');
  const parsed = ParamsSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? 'Invalid request', 400);
  const { db, table, column, key, inline } = parsed.data;
  if (!(await listDatabases()).includes(db)) return jsonError('Database not found', 404);
  const s = await getTableStructure(db, table).catch(() => null);
  if (!s) return jsonError('Table not found', 404);
  const col = s.columns.find((c) => c.name === column);
  if (!col || !isBinaryType(col.dataType)) return jsonError('Not a binary column', 400);
  const keys = Object.keys(key);
  if (!s.primaryKey.length || keys.length !== s.primaryKey.length || !s.primaryKey.every((k) => keys.includes(k))) {
    return jsonError('Row key does not match the primary key', 400);
  }
  if (keys.some((k) => key[k].kind !== 'text' && key[k].kind !== 'hex')) return jsonError('Invalid row key', 400);

  const where = s.primaryKey.map((k) => `${quoteId(k)} = ?`).join(' AND ');
  const values = s.primaryKey.map((k) => {
    const v = key[k];
    return v.kind === 'hex' ? Buffer.from(v.hex, 'hex') : v.kind === 'text' ? v.text : null;
  });
  try {
    const [[size]] = await withConnection(db, (c) =>
      c.query<RowDataPacket[]>(`SELECT LENGTH(${quoteId(column)}) AS n FROM ${quoteId(table)} WHERE ${where} LIMIT 1`, values),
    );
    if (!size) return jsonError('Row not found (it may have been changed or deleted)', 404);
    if (size.n == null) return jsonError('The value is NULL', 404);
    if (Number(size.n) > MAX_BYTES) return jsonError('Values over 64 MB can\'t be downloaded here; use SELECT … INTO DUMPFILE or the mysql client.', 413);
    const [[row]] = await withConnection(db, (c) =>
      c.query<RowDataPacket[]>(`SELECT ${quoteId(column)} AS v FROM ${quoteId(table)} WHERE ${where} LIMIT 1`, values),
    );
    const buf: Buffer = Buffer.isBuffer(row?.v) ? row.v : Buffer.from(String(row?.v ?? ''), 'binary');
    const kind = sniff(buf.subarray(0, 16).toString('hex'));
    const name = `${table}-${column}.${kind.ext}`.replace(/[^\w.-]+/g, '_');
    const showInline = inline === '1' && kind.image;
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type': kind.mime,
        'Content-Length': String(buf.length),
        'Content-Disposition': `${showInline ? 'inline' : 'attachment'}; filename="${name}"`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    const err = e as { errno?: number; sqlMessage?: string; message?: string };
    return jsonError(err.sqlMessage ? `#${err.errno} - ${err.sqlMessage}` : (err.message ?? 'Failed'), 500);
  }
}
