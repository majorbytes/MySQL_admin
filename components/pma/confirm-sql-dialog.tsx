'use client';
import { Loader2 } from 'lucide-react';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

/**
 * phpMyAdmin's "Do you really want to execute …?" confirmation: shows the exact statements and
 * stays open (with a spinner) until the action finishes, so errors can't be missed.
 */
export function ConfirmSqlDialog({
  open,
  title,
  description,
  sql,
  confirmLabel = 'OK',
  destructive = true,
  pending,
  error,
  children,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  sql: string[];
  confirmLabel?: string;
  destructive?: boolean;
  pending: boolean;
  error?: string | null;
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && !pending && onCancel()}>
      <AlertDialogContent className="sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              {description && <div>{description}</div>}
              <p>Do you really want to execute the following?</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <pre className="pma-sql max-h-60 overflow-auto">{sql.join(';\n') + ';'}</pre>
        {children}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant={destructive ? 'destructive' : 'default'} onClick={onConfirm} disabled={pending}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
