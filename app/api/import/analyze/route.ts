import { z } from 'zod';
import { getSession, poolId } from '@/lib/auth/session';
import { isSameOrigin, jsonError, ndjsonResponse } from '@/lib/http';
import { analyzeCsv, type AnalyzeEvent } from '@/lib/transfer/analyze';
import { DELIMITERS, NULL_MARKERS } from '@/lib/transfer/csv';
import { getUpload } from '@/lib/transfer/uploads';

const AnalyzeSchema = z.object({
  uploadId: z.uuid(),
  delimiter: z.enum(DELIMITERS),
  hasHeader: z.boolean(),
  nullMarker: z.enum(NULL_MARKERS),
  sampleRows: z.number().int().min(100).max(10_000_000).nullable(),
});

/** Database › Import › "Create a new table": reads an uploaded CSV and suggests a table design (NDJSON stream). */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return jsonError('Forbidden', 403);
  const cfg = await getSession();
  if (!cfg) return jsonError('Not connected', 401, 'UNAUTHENTICATED');
  const parsed = AnalyzeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError('Invalid analysis options', 400);
  const o = parsed.data;
  const upload = await getUpload(o.uploadId, poolId(cfg));
  if (!upload) return jsonError('Upload not found or expired. Choose the file again.', 404);
  const ac = new AbortController();
  req.signal.addEventListener('abort', () => ac.abort());
  return ndjsonResponse<AnalyzeEvent>(
    analyzeCsv({ ...o, path: upload.path, size: upload.meta.size, signal: ac.signal }),
    { type: 'heartbeat' },
    () => ac.abort(),
  );
}
