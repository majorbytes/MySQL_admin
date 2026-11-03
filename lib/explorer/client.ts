import type { Filter, RowsResponse } from './types';

export class HttpError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

export interface RowsParams {
  page: number;
  pageSize: number;
  sort?: string;
  dir: 'asc' | 'desc';
  filters: Filter[];
}

export async function fetchTableRows(
  database: string,
  table: string,
  q: RowsParams,
  signal?: AbortSignal,
): Promise<RowsResponse> {
  const sp = new URLSearchParams({ page: String(q.page), pageSize: String(q.pageSize), dir: q.dir });
  if (q.sort) sp.set('sort', q.sort);
  if (q.filters.length) sp.set('filters', JSON.stringify(q.filters));
  const res = await fetch(
    `/api/db/${encodeURIComponent(database)}/tables/${encodeURIComponent(table)}/rows?${sp}`,
    { signal, cache: 'no-store' },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    throw new HttpError(body.error ?? `Request failed (${res.status})`, res.status, body.code);
  }
  return res.json();
}
