'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Download, FileUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RowsQuerySchema } from '@/lib/explorer/types';
import { exportUrl } from '@/lib/transfer/client';

/** Export buttons for one table. Uses the Browse tab's active filters (from the URL) when there are any. */
export function TableTransferButtons({ database, table, isView }: { database: string; table: string; isView: boolean }) {
  const sp = useSearchParams();
  const parsed = RowsQuerySchema.safeParse(Object.fromEntries(sp));
  const filters = parsed.success ? parsed.data.filters : [];
  const suffix = filters.length ? ' (filtered)' : '';
  const common = { database, tables: [table], filters };

  return (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      <Button asChild variant="outline" size="sm">
        <a href={exportUrl({ ...common, format: 'csv' })} download title={filters.length ? 'Rows matching the current filters' : 'All rows'}>
          <Download className="mr-1 h-3.5 w-3.5" aria-hidden /> CSV{suffix}
        </a>
      </Button>
      <Button asChild variant="outline" size="sm">
        <a href={exportUrl({ ...common, format: 'sql', structure: !filters.length, data: !isView })} download>
          <Download className="mr-1 h-3.5 w-3.5" aria-hidden /> SQL{suffix}
        </a>
      </Button>
      {!isView && (
        <Button asChild variant="ghost" size="sm">
          <Link href={`/db/${encodeURIComponent(database)}/transfer?table=${encodeURIComponent(table)}`}>
            <FileUp className="mr-1 h-3.5 w-3.5" aria-hidden /> Import CSV
          </Link>
        </Button>
      )}
    </div>
  );
}
