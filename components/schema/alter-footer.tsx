'use client';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatInt } from '@/lib/explorer/format';
import { buildAlterSql, isLikelyRebuild } from '@/lib/schema/ddl';
import { ALGORITHMS, LOCKS, type AlterOp, type AlterOptions } from '@/lib/schema/types';
import { HelpTip } from '@/components/help/help-tip';

interface Props {
  table: string;
  ops: AlterOp[] | null; // null = form invalid
  options: AlterOptions;
  onOptionsChange: (o: AlterOptions) => void;
  rowEstimate: number | null;
  pending: boolean;
  error: string | null;
  destructive?: boolean;
  applyLabel?: string;
  onCancel: () => void;
  onApply: () => void;
}

const BIG_TABLE = 100_000;

/** SQL preview + algorithm/lock options + apply/cancel, shared by all schema dialogs. */
export function AlterFooter({
  table, ops, options, onOptionsChange, rowEstimate, pending, error, destructive, applyLabel = 'Apply', onCancel, onApply,
}: Props) {
  const sql = ops ? buildAlterSql(table, ops, options) : null;
  const rebuild = ops?.some(isLikelyRebuild) && (rowEstimate ?? 0) >= BIG_TABLE;

  return (
    <>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">SQL that will run</p>
        <pre className="max-h-40 overflow-auto rounded-md border bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap" aria-live="polite">
          {sql ?? '-- fix the highlighted fields to see the statement'}
        </pre>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-sm">
        <div className="flex items-center gap-2">
          <HelpTip label="Algorithm and Lock" href="/help/structure#editing-a-column">
            DEFAULT lets the server choose. On big, busy tables pick INSTANT or INPLACE with Lock NONE: the server then
            refuses the change instead of blocking writes or copying the whole table.
          </HelpTip>
          <Label htmlFor="alg" className="font-normal text-muted-foreground">Algorithm</Label>
          <Select value={options.algorithm} onValueChange={(v) => onOptionsChange({ ...options, algorithm: v as AlterOptions['algorithm'] })}>
            <SelectTrigger id="alg" className="h-8 w-28"><SelectValue /></SelectTrigger>
            <SelectContent>{ALGORITHMS.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="lock" className="font-normal text-muted-foreground">Lock</Label>
          <Select value={options.lock} onValueChange={(v) => onOptionsChange({ ...options, lock: v as AlterOptions['lock'] })}>
            <SelectTrigger id="lock" className="h-8 w-28"><SelectValue /></SelectTrigger>
            <SelectContent>{LOCKS.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">
          INSTANT/INPLACE + Lock NONE make the server refuse rather than block writes or copy the table.
        </p>
      </div>

      {rebuild && (
        <p className="flex items-start gap-2 text-xs text-amber-600 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          This table has ~{formatInt(rowEstimate ?? 0)} rows. This change will probably rebuild it, which can take a while and
          may block writes until it finishes.
        </p>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="break-words">{error}</AlertDescription>
        </Alert>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button>
        <Button variant={destructive ? 'destructive' : 'default'} onClick={onApply} disabled={!ops || pending}>
          {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
          {pending ? 'Applying…' : applyLabel}
        </Button>
      </DialogFooter>
    </>
  );
}
