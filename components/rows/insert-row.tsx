'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { RowDialog } from './row-dialog';
import { SuccessMessage } from '@/components/pma/panel';
import type { TableStructure } from '@/lib/explorer/types';

/** Insert tab: the row form inline; after saving it resets for the next row (like phpMyAdmin). */
export function InsertRow({ database, structure }: { database: string; structure: TableStructure }) {
  const router = useRouter();
  const [round, setRound] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const browse = `/db/${encodeURIComponent(database)}/tables/${encodeURIComponent(structure.table.name)}`;

  return (
    <div className="flex flex-col gap-4">
      {flash && (
        <SuccessMessage
          message={
            <>
              {flash}{' '}
              <Link href={browse} className="pma-link">Browse the table</Link>
            </>
          }
          onDismiss={() => setFlash(null)}
        />
      )}
      <RowDialog
        key={round}
        inline
        database={database}
        structure={structure}
        onClose={() => router.push(browse)}
        onSaved={(m) => {
          setFlash(m);
          setRound((r) => r + 1);
        }}
      />
    </div>
  );
}
