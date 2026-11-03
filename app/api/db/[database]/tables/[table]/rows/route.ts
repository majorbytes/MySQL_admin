import type { NextRequest } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { TIMEOUT_ERRNOS } from '@/lib/db/dialect';
import { getTableStructure } from '@/lib/explorer/metadata';
import { fetchRows, ExplorerError } from '@/lib/explorer/rows';
import { RowsQuerySchema } from '@/lib/explorer/types';
import { decodeParam } from '@/lib/params';

const err = (error: string, status: number, code?: string) => Response.json({ error, code }, { status });

export async function GET(req: NextRequest, ctx: RouteContext<'/api/db/[database]/tables/[table]/rows'>) {
  if (!(await getSession())) return err('Not connected', 401, 'UNAUTHENTICATED');

  const p = await ctx.params;
  const database = decodeParam(p.database);
  const table = decodeParam(p.table);

  const parsed = RowsQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return err(parsed.error.issues[0]?.message ?? 'Invalid query', 400, 'BAD_REQUEST');

  try {
    const structure = await getTableStructure(database, table);
    if (!structure) return err('Table not found', 404, 'NOT_FOUND');
    const body = await fetchRows(database, structure, parsed.data);
    return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (e instanceof ExplorerError) return err(e.message, e.status, e.code);
    const m = e as { errno?: number; code?: string; sqlMessage?: string };
    if (m.errno && TIMEOUT_ERRNOS.has(m.errno)) {
      return err('Query timed out. Filter on an indexed column or sort by the primary key.', 504, 'TIMEOUT');
    }
    if (m.code === 'ER_DBACCESS_DENIED_ERROR' || m.code === 'ER_TABLEACCESS_DENIED_ERROR') {
      return err(m.sqlMessage ?? 'Access denied', 403, m.code);
    }
    if ((e as Error).name === 'UnauthenticatedError') return err('Session expired', 401, 'UNAUTHENTICATED');
    console.error('[rows]', e);
    return err('Failed to load rows', 500, m.code);
  }
}
