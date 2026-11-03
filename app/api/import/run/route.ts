import { z } from 'zod';
import { getSession, poolId } from '@/lib/auth/session';
import { getTableStructure } from '@/lib/explorer/metadata';
import { isSameOrigin, jsonError, ndjsonResponse } from '@/lib/http';
import { cancelQuery, isRunning } from '@/lib/query/registry';
import { isBinaryType, runCsvImport, runSqlImport } from '@/lib/transfer/import';
import { ImportRunSchema, type ImportEvent } from '@/lib/transfer/types';
import { deleteUpload, getUpload } from '@/lib/transfer/uploads';

/** Executes a previously uploaded file, streaming NDJSON progress events. Aborting the request cancels. */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return jsonError('Forbidden', 403);
  const cfg = await getSession();
  if (!cfg) return jsonError('Not connected', 401, 'UNAUTHENTICATED');

  const parsed = ImportRunSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'Invalid import options', fieldErrors: z.flattenError(parsed.error).fieldErrors }, { status: 400 });
  }
  const run = parsed.data;
  const owner = poolId(cfg);
  const upload = await getUpload(run.uploadId, owner);
  if (!upload) return jsonError('Upload not found or expired. Choose the file again.', 404);
  if (isRunning(run.uploadId)) return jsonError('This file is already being imported', 409);

  const binaryColumns = new Set<string>();
  if (run.kind === 'csv') {
    const s = await getTableStructure(run.database, run.table);
    if (!s) return jsonError(`Table "${run.table}" not found`, 404);
    if (s.table.kind !== 'table') return jsonError('Cannot import into a view', 400);
    const cols = new Map(s.columns.map((c) => [c.name, c]));
    for (const c of s.columns) if (isBinaryType(c.dataType)) binaryColumns.add(c.name);
    const targets = run.mapping.filter((m): m is string => !!m);
    if (!targets.length) return jsonError('Map at least one CSV column to a table column', 400);
    if (new Set(targets).size !== targets.length) return jsonError('Two CSV columns are mapped to the same table column', 400);
    for (const t of targets) {
      const c = cols.get(t);
      if (!c) return jsonError(`Column "${t}" does not exist`, 400);
      if (c.generationExpression || /\b(VIRTUAL|STORED|PERSISTENT)\b/i.test(c.extra)) {
        return jsonError(`Column "${t}" is generated and can't be imported into`, 400);
      }
    }
  }

  const common = { importId: run.uploadId, cfg, owner, file: { path: upload.path, size: upload.meta.size } };
  const inner = run.kind === 'sql' ? runSqlImport({ ...common, ...run }) : runCsvImport({ ...common, ...run, binaryColumns });

  // Delete the uploaded file once the import finishes or is cancelled
  async function* withCleanup(): AsyncGenerator<ImportEvent> {
    try {
      yield* inner;
    } finally {
      await deleteUpload(run.uploadId);
    }
  }

  return ndjsonResponse<ImportEvent>(withCleanup(), { type: 'heartbeat' }, () => cancelQuery(run.uploadId));
}
