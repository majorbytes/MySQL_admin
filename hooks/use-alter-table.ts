'use client';
import { useCallback, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { alterTableAction } from '@/app/actions/schema';
import { rowsKey } from '@/hooks/use-table-rows';
import type { AlterOp, AlterOptions } from '@/lib/schema/types';

export interface AlterSuccess {
  sql: string;
  elapsedMs: number;
  warnings: number;
}

export function useAlterTable(database: string, table: string) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const queryClient = useQueryClient();

  const apply = useCallback(
    (ops: AlterOp[], opts: AlterOptions, onSuccess: (r: AlterSuccess) => void) => {
      setError(null);
      startTransition(async () => {
        const res = await alterTableAction({ database, table, ops, ...opts }).catch((e: Error) => ({
          ok: false as const,
          error: e.message || 'Request failed',
        }));
        if (!res.ok) {
          setError(res.error);
          return;
        }
        // Structure is server-rendered (revalidated by the action); rows are client-cached
        await queryClient.invalidateQueries({ queryKey: rowsKey(database, table) });
        router.refresh();
        onSuccess(res.data);
      });
    },
    [database, table, queryClient, router],
  );

  return { apply, pending, error, clearError: () => setError(null) };
}
