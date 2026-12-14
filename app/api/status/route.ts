import type { RowDataPacket } from 'mysql2/promise';
import { getSession } from '@/lib/auth/session';
import { withConnection } from '@/lib/db/connection';
import { jsonError } from '@/lib/http';
import { MONITOR_KEYS, type StatusSample } from '@/lib/server/monitor-shared';

export const dynamic = 'force-dynamic';

/** One sample of the counters charted by Server › Status › Monitor. */
export async function GET() {
  if (!(await getSession())) return jsonError('Not connected', 401, 'UNAUTHENTICATED');
  try {
    const rows = await withConnection(null, async (c) => (await c.query<RowDataPacket[]>('SHOW GLOBAL STATUS'))[0]);
    const wanted = new Set(MONITOR_KEYS.map((k) => k.toLowerCase()));
    const values: Record<string, number> = {};
    for (const r of rows) {
      const name = String(r.Variable_name);
      if (!wanted.has(name.toLowerCase())) continue;
      const key = MONITOR_KEYS.find((k) => k.toLowerCase() === name.toLowerCase())!;
      values[key] = Number(r.Value) || 0;
    }
    const body: StatusSample = { t: Date.now(), values };
    return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return jsonError((e as Error).message, 502);
  }
}
