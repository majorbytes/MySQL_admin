'use client';
import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAlterTable, type AlterSuccess } from '@/hooks/use-alter-table';
import type { AlterOp, AlterOptions } from '@/lib/schema/types';
import type { TableStructure } from '@/lib/explorer/types';
import { AlterFooter } from './alter-footer';

interface Props {
  database: string;
  structure: TableStructure;
  title: React.ReactNode;
  description: React.ReactNode;
  ops: AlterOp[];
  destructive?: boolean;
  applyLabel: string;
  onClose: () => void;
  onDone: (r: AlterSuccess) => void;
}

/** For one-click changes (drop column/index, add surrogate key): show the SQL, confirm, apply. */
export function ConfirmAlterDialog({ database, structure, title, description, ops, destructive, applyLabel, onClose, onDone }: Props) {
  const [options, setOptions] = useState<AlterOptions>({ algorithm: 'DEFAULT', lock: 'DEFAULT' });
  const { apply, pending, error } = useAlterTable(database, structure.table.name);

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <AlterFooter
          table={structure.table.name}
          ops={ops}
          options={options}
          onOptionsChange={setOptions}
          rowEstimate={structure.table.rowEstimate}
          pending={pending}
          error={error}
          destructive={destructive}
          applyLabel={applyLabel}
          onCancel={onClose}
          onApply={() => apply(ops, options, onDone)}
        />
      </DialogContent>
    </Dialog>
  );
}
