'use client';
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Download, Loader2 } from 'lucide-react';
import { exportProgramAction } from '@/app/actions/programs';
import { SqlEditor } from '@/components/query/sql-editor';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { ProgramKind } from '@/lib/schema/programs';

export const selectCls =
  'h-8 rounded-md border bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
export const rowLink =
  'inline-flex items-center gap-1 text-link hover:underline disabled:pointer-events-none disabled:text-muted-foreground disabled:no-underline';

export function Field({ label, htmlFor, children, className, hint }: { label: React.ReactNode; htmlFor?: string; children: React.ReactNode; className?: string; hint?: React.ReactNode }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={htmlFor} className="inline-flex h-5 items-center gap-1">{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** CodeMirror box for a routine / trigger / event body. */
export function BodyEditor({ value, onChange, label = 'Definition' }: { value: string; onChange: (v: string) => void; label?: string }) {
  const noop = useCallback(() => {}, []);
  return (
    <div className="space-y-1.5">
      <Label className="inline-flex h-5 items-center">{label}</Label>
      <div className="h-56 overflow-hidden rounded-md border" data-testid="body-editor">
        <SqlEditor value={value} onChange={onChange} onRun={noop} />
      </div>
    </div>
  );
}

/** Editor dialog with the generated SQL and Save; `onSave` runs it for real. */
export function ProgramDialog({
  title, description, children, sql, problem, error, notes, pending, saveLabel, onSave, onClose,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  sql: string[] | null;
  problem: string | null;
  error: string | null;
  notes?: React.ReactNode;
  pending: boolean;
  saveLabel: string;
  onSave: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        <div className="space-y-1.5">
          <Label>SQL that will run</Label>
          <pre className="pma-sql max-h-56 min-h-10 overflow-auto whitespace-pre-wrap">
            {sql ? sql.map((s) => `${s};`).join('\n\n') : <span className="text-muted-foreground">{problem ?? 'Fill in the form.'}</span>}
          </pre>
          {notes}
        </div>
        {error && (
          <p role="alert" className="whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button onClick={onSave} disabled={!sql || pending}>
            {pending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
            {saveLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Shows the server's CREATE statement wrapped in DELIMITER, with Copy and Download. */
export function ExportDialog({ database, kind, name, onClose }: { database: string; kind: ProgramKind; name: string; onClose: () => void }) {
  const [state, setState] = useState<{ sql: string } | { error: string } | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    exportProgramAction({ database, kind, name }).then((r) => live && setState(r.ok ? r.data : { error: r.error }));
    return () => {
      live = false;
    };
  }, [database, kind, name]);
  const sql = state && 'sql' in state ? state.sql : null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Export {kind.toLowerCase()} <span className="font-mono">{name}</span></DialogTitle>
          <DialogDescription>Ready for the mysql client or an import: DELIMITER lets the body contain semicolons.</DialogDescription>
        </DialogHeader>
        {!state && <p className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" aria-hidden /> Loading…</p>}
        {state && 'error' in state && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        {sql && <pre className="pma-sql max-h-[55dvh] overflow-auto whitespace-pre-wrap" data-testid="export-sql">{sql}</pre>}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={!sql}
            onClick={() => {
              if (!sql) return;
              navigator.clipboard?.writeText(sql).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? <Check className="mr-1 h-4 w-4" aria-hidden /> : <Copy className="mr-1 h-4 w-4" aria-hidden />}
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button
            variant="outline"
            disabled={!sql}
            onClick={() => {
              if (!sql) return;
              const a = document.createElement('a');
              a.href = URL.createObjectURL(new Blob([sql], { type: 'application/sql' }));
              a.download = `${database}.${name}.sql`;
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            <Download className="mr-1 h-4 w-4" aria-hidden /> Download
          </Button>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Calls a save action for real and reports back; shared by the three editors. */
export function useSave<T>(run: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, onDone: (d: T) => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setPending(true);
    setError(null);
    try {
      const r = await run();
      if (r.ok) onDone(r.data);
      else setError(r.error);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  };
  return { save, pending, error };
}
