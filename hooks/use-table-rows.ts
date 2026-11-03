'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchTableRows, type RowsParams } from '@/lib/explorer/client';

export const rowsKey = (database: string, table: string) => ['rows', database, table] as const;

export function useTableRows(database: string, table: string, params: RowsParams) {
  return useQuery({
    queryKey: [...rowsKey(database, table), params],
    queryFn: ({ signal }) => fetchTableRows(database, table, params, signal), // aborts superseded requests
    placeholderData: keepPreviousData,
  });
}
