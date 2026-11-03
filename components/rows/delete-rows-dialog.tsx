'use client';
import { useState, useTransition } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { deleteRowsAction } from '@/app/actions/rows';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { rowsKey } from '@/hooks/use-table-rows';
import type { TableStructure } from '@/lib/explorer/types';
import type { RowKey } from '@/lib/rows/client';
import { buildDelete, inlineParams } from '@/lib/rows/dml';

interface Props {
  database: string;
  structure: TableStructure;
  keys: RowKey[];
  onClose: () => void;
  onDeleted: (message: string) => void;
}

export function DeleteRowsDialog({ database, structure, keys, onClose, onDeleted }: Props) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const t = structure.table.name;
  const ordered = keys.map((k) => Object.fromEntries(structure.primaryKey.map((c) => [c, k[c]])));
  const preview = inlineParams(buildDelete(t, ordered));

  const confirm = () =>
    startTransition(async () => {
      setError(null);
      const res = await deleteRowsAction({ database, table: t, keys });
      if (!res.ok) return setError(res.error);
      await queryClient.invalidateQueries({ queryKey: rowsKey(database, t) });
      const missing = keys.length - res.data.deleted;
      onDeleted(
        `Deleted ${res.data.deleted} row${res.data.deleted === 1 ? '' : 's'}` +
          (missing > 0 ? ` (${missing} had already been deleted by someone else).` : '.'),
      );
    });

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Delete {keys.length} row{keys.length === 1 ? '' : 's'}?</DialogTitle>
          <DialogDescription>
            This permanently removes the selected row{keys.length === 1 ? '' : 's'} from <span className="font-mono">{t}</span>. Foreign keys
            with ON DELETE CASCADE may remove related rows in other tables too.
          </DialogDescription>
        </DialogHeader>
        <pre className="max-h-40 overflow-auto rounded-md border bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap">{preview}</pre>
        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
