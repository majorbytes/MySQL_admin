import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ConnectionConfig } from '@/lib/db/types';

/**
 * Squeal Admin's own small settings store (phpMyAdmin keeps these in its "configuration storage"
 * database). A JSON file in DATA_DIR, keyed by database server; never holds passwords.
 * Writes are serialized in-process and atomic (temp file + rename).
 */

export interface Bookmark {
  id: string;
  /** MySQL account that created it. */
  owner: string;
  label: string;
  sql: string;
  /** Database it belongs to; null = server level. */
  database: string | null;
  /** Visible to every account on this server. */
  shared: boolean;
  createdAt: string;
}

export type DesignerLayout = Record<string, { x: number; y: number }>;

interface ServerData {
  bookmarks: Bookmark[];
  designer: Record<string, DesignerLayout>;
}
interface StoreFile {
  version: 1;
  servers: Record<string, ServerData>;
}

const DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const FILE = path.join(DIR, 'store.json');
const MAX_BYTES = 20 * 1024 * 1024;

let chain: Promise<unknown> = Promise.resolve();
let cache: StoreFile | null = null;

/** One key per database server (not per account): a hash, so the file doesn't list your hosts. */
export const serverKey = (cfg: ConnectionConfig) => createHash('sha256').update(`${cfg.host.toLowerCase()}:${cfg.port}`).digest('hex').slice(0, 32);

async function load(): Promise<StoreFile> {
  if (cache) return cache;
  try {
    const parsed = JSON.parse(await fs.readFile(FILE, 'utf8')) as StoreFile;
    cache = parsed?.version === 1 && parsed.servers ? parsed : { version: 1, servers: {} };
  } catch {
    cache = { version: 1, servers: {} };
  }
  return cache;
}

async function save(data: StoreFile) {
  const text = JSON.stringify(data);
  if (text.length > MAX_BYTES) throw new Error('The settings store is full (20 MB). Delete some bookmarks.');
  await fs.mkdir(DIR, { recursive: true });
  const tmp = `${FILE}.${randomUUID()}.tmp`;
  await fs.writeFile(tmp, text, { mode: 0o600 });
  await fs.rename(tmp, FILE);
}

const server = (data: StoreFile, key: string): ServerData => (data.servers[key] ??= { bookmarks: [], designer: {} });

/** Reads under the same lock as writes, so a reader never sees a half-applied change. */
export function readStore<T>(cfg: ConnectionConfig, fn: (s: ServerData) => T): Promise<T> {
  const run = chain.then(async () => fn(structuredClone(server(await load(), serverKey(cfg)))));
  chain = run.catch(() => {});
  return run;
}

export function updateStore<T>(cfg: ConnectionConfig, fn: (s: ServerData) => T): Promise<T> {
  const run = chain.then(async () => {
    const data = await load();
    const before = JSON.stringify(data);
    const result = fn(server(data, serverKey(cfg)));
    try {
      await save(data);
    } catch (e) {
      cache = JSON.parse(before) as StoreFile; // roll back the in-memory copy
      const err = e as NodeJS.ErrnoException;
      throw new Error(err.code === 'EACCES' || err.code === 'EROFS' ? `Can't write the settings store in ${DIR} (${err.code}). Set DATA_DIR to a writable folder.` : err.message);
    }
    return result;
  });
  chain = run.catch(() => {});
  return run;
}
