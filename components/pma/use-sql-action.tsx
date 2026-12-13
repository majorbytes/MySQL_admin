'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ActionResult } from '@/lib/db/types';
import { ConfirmSqlDialog } from '@/components/pma/confirm-sql-dialog';
import { ErrorMessage, SuccessMessage } from '@/components/pma/panel';

type Run = (dryRun: boolean) => Promise<ActionResult<{ sql: string[] }>>;

interface Pending {
  title: string;
  description?: React.ReactNode;
  confirmLabel: string;
  destructive: boolean;
  sql: string[];
  run: Run;
  success: React.ReactNode;
  onDone?: () => void;
}

/**
 * Dry run → confirm → run, for actions that take a `dryRun` flag. E.g. every account change goes: dry run → "Do you really want to execute…?" with the exact
 * statements → run → green box with what ran (passwords shown as ***).
 */
export function useSqlAction() {
  const router = useRouter();
  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [running, setRunning] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [result, setResult] = useState<{ kind: 'ok'; message: React.ReactNode; sql: string[] } | { kind: 'error'; message: string } | null>(null);

  async function prepare(opts: Omit<Pending, 'sql' | 'confirmLabel' | 'destructive'> & { confirmLabel?: string; destructive?: boolean }) {
    setPreparing(true);
    setResult(null);
    try {
      const r = await opts.run(true);
      if (!r.ok) {
        setResult({ kind: 'error', message: r.error });
        return;
      }
      setDialogError(null);
      setConfirm({ confirmLabel: 'Go', destructive: false, ...opts, sql: r.data.sql });
    } catch (e) {
      setResult({ kind: 'error', message: (e as Error).message });
    } finally {
      setPreparing(false);
    }
  }

  async function execute() {
    if (!confirm) return;
    setRunning(true);
    setDialogError(null);
    try {
      const r = await confirm.run(false);
      if (!r.ok) {
        setDialogError(r.error);
        return;
      }
      setResult({ kind: 'ok', message: confirm.success, sql: r.data.sql });
      const done = confirm.onDone;
      setConfirm(null);
      if (done) done();
      else router.refresh();
    } catch (e) {
      setDialogError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const dialog = (
    <ConfirmSqlDialog
      open={!!confirm}
      title={confirm?.title ?? ''}
      description={confirm?.description}
      sql={confirm?.sql ?? []}
      confirmLabel={confirm?.confirmLabel}
      destructive={confirm?.destructive}
      pending={running}
      error={dialogError}
      onConfirm={execute}
      onCancel={() => setConfirm(null)}
    />
  );

  const banner = result ? (
    result.kind === 'ok' ? (
      <SuccessMessage message={result.message} sql={result.sql} onDismiss={() => setResult(null)} />
    ) : (
      <ErrorMessage>
        <span className="whitespace-pre-wrap">{result.message}</span>
      </ErrorMessage>
    )
  ) : null;

  return { prepare, preparing, dialog, banner, clear: () => setResult(null) };
}
