import 'server-only';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';

// Imports are uploaded to disk first, then executed from disk. That keeps memory flat for
// multi-GB dumps and lets the upload (with a progress bar) finish before any SQL runs.
const DIR = process.env.UPLOAD_DIR || path.join(os.tmpdir(), 'squeal-admin-uploads');
export const MAX_UPLOAD_BYTES = (Number(process.env.MAX_IMPORT_MB) || 1024) * 1024 * 1024;
const TTL_MS = 60 * 60 * 1000; // uploads that are never imported are removed after an hour

export interface UploadMeta {
  id: string;
  owner: string; // poolId of the uploading session: only that login can run/see it
  name: string;
  size: number;
  createdAt: number;
}

export class UploadTooLargeError extends Error {}

const dataPath = (id: string) => path.join(DIR, `${id}.bin`);
const metaPath = (id: string) => path.join(DIR, `${id}.json`);
const UUID = /^[0-9a-f-]{36}$/i;

export async function saveUpload(body: ReadableStream<Uint8Array>, owner: string, name: string): Promise<UploadMeta> {
  await mkdir(/* turbopackIgnore: true */ DIR, { recursive: true, mode: 0o700 });
  void sweep();
  const id = randomUUID();
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES) cb(new UploadTooLargeError(`File is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`));
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(body as unknown as NodeWebReadableStream), limit, createWriteStream(dataPath(id), { mode: 0o600 }));
  } catch (err) {
    await unlink(dataPath(id)).catch(() => {});
    throw err;
  }
  const meta: UploadMeta = { id, owner, name: path.basename(name).slice(0, 200) || 'upload', size, createdAt: Date.now() };
  await writeFile(metaPath(id), JSON.stringify(meta), { mode: 0o600 });
  return meta;
}

export async function getUpload(id: string, owner: string): Promise<{ meta: UploadMeta; path: string } | null> {
  if (!UUID.test(id)) return null;
  try {
    const meta = JSON.parse(await readFile(metaPath(id), 'utf8')) as UploadMeta;
    return meta.owner === owner ? { meta, path: dataPath(id) } : null;
  } catch {
    return null;
  }
}

export async function deleteUpload(id: string): Promise<void> {
  if (!UUID.test(id)) return;
  await Promise.all([unlink(dataPath(id)).catch(() => {}), unlink(metaPath(id)).catch(() => {})]);
}

async function sweep(): Promise<void> {
  try {
    for (const f of await readdir(/* turbopackIgnore: true */ DIR)) {
      if (!f.endsWith('.json')) continue;
      const id = f.slice(0, -5);
      try {
        const meta = JSON.parse(await readFile(metaPath(id), 'utf8')) as UploadMeta;
        if (Date.now() - meta.createdAt > TTL_MS) await deleteUpload(id);
      } catch {
        await deleteUpload(id);
      }
    }
  } catch {
    /* directory may not exist yet */
  }
}
