'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { DEFAULT_PAGE_SIZE, RowsQuerySchema } from '@/lib/explorer/types';
import type { RowsParams } from '@/lib/explorer/client';

export function useTableUrlState() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const state: RowsParams = useMemo(() => {
    const parsed = RowsQuerySchema.safeParse(Object.fromEntries(sp));
    return parsed.success ? parsed.data : RowsQuerySchema.parse({});
  }, [sp]);

  const update = useCallback(
    (patch: Partial<RowsParams>) => {
      const next = { ...state, ...patch };
      const p = new URLSearchParams(sp); // preserve unrelated params
      const setOrDelete = (k: string, v: string | undefined) => (v ? p.set(k, v) : p.delete(k));
      setOrDelete('page', next.page > 1 ? String(next.page) : undefined);
      setOrDelete('pageSize', next.pageSize !== DEFAULT_PAGE_SIZE ? String(next.pageSize) : undefined);
      setOrDelete('sort', next.sort);
      setOrDelete('dir', next.sort && next.dir === 'desc' ? 'desc' : undefined);
      setOrDelete('filters', next.filters.length ? JSON.stringify(next.filters) : undefined);
      const qs = p.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [state, sp, router, pathname],
  );

  return [state, update] as const;
}
