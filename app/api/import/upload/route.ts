import { getSession, poolId } from '@/lib/auth/session';
import { isSameOrigin, jsonError } from '@/lib/http';
import { MAX_UPLOAD_BYTES, saveUpload, UploadTooLargeError } from '@/lib/transfer/uploads';

/** Streams the raw request body to a temp file. The file is executed later by /api/import/run. */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return jsonError('Forbidden', 403);
  const cfg = await getSession();
  if (!cfg) return jsonError('Not connected', 401, 'UNAUTHENTICATED');
  if (!req.body) return jsonError('Empty upload', 400);
  if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES) {
    return jsonError(`File is larger than the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit (MAX_IMPORT_MB)`, 413, 'TOO_LARGE');
  }
  const name = new URL(req.url).searchParams.get('name') ?? 'upload';
  try {
    const meta = await saveUpload(req.body, poolId(cfg), name);
    return Response.json({ uploadId: meta.id, name: meta.name, size: meta.size });
  } catch (err) {
    if (err instanceof UploadTooLargeError) return jsonError(err.message, 413, 'TOO_LARGE');
    console.error('[upload]', err);
    return jsonError('Upload failed', 500);
  }
}
