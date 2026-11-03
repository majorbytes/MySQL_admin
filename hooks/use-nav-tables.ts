'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { navTablesAction } from '@/app/actions/server';

export const navTablesKey = (database: string) => ['nav-tables', database] as const;

/** Table list of one database for the navigation tree (shared cache with the context bar). */
export function useNavTables(database: string | null, enabled = true) {
  return useQuery({
    queryKey: navTablesKey(database ?? ''),
    enabled: !!database && enabled,
    queryFn: async () => {
      const res = await navTablesAction(database!);
      if (!res.ok) throw new Error(res.error);
      return res.data;
    },
  });
}

/** After a schema change: refresh server-rendered pages and the navigation tree. */
export function useRefreshSchema() {
  const router = useRouter();
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['nav-tables'] });
    void qc.invalidateQueries({ queryKey: ['rows'] });
    router.refresh();
  }, [qc, router]);
}
