'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Copy, Loader2, PencilLine, Plus, Trash2, Type } from 'lucide-react';
import { alterDatabaseCollationAction, copyDatabaseAction, dropDatabasesAction, renameDatabaseAction } from '@/app/actions/server';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmSqlDialog } from '@/components/pma/confirm-sql-dialog';
import { ErrorMessage, Panel, SuccessMessage } from '@/components/pma/panel';
import { CollationSelect } from '@/components/server/collation-select';
import { useRefreshSchema } from '@/hooks/use-nav-tables';
import { SYSTEM_SCHEMAS } from '@/lib/db/types';
import { quoteId } from '@/lib/schema/ddl';
import type { CollationInfo } from '@/lib/server/info';
import { HelpTip } from '@/components/help/help-tip';

const enc = encodeURIComponent;

type Pending =
  | { kind: 'rename'; to: string; adjustPrivileges: boolean }
  | { kind: 'copy'; to: string; mode: 'structure' | 'data' | 'both'; createDatabase: boolean; dropExisting: boolean; keepAutoIncrement: boolean; adjustPrivileges: boolean; switchTo: boolean };

export function DatabaseOperations({
  database,
  collation,
  collations,
  renamedFrom,
}: {
  database: string;
  collation: string;
  collations: CollationInfo[];
  /** set after a rename redirected here */
  renamedFrom?: string;
}) {
  const router = useRouter();
  const refresh = useRefreshSchema();
  const [name, setName] = useState('');
  const [cols, setCols] = useState('4');
  const [coll, setColl] = useState(collation);
  const [flash, setFlash] = useState<{ message: string; sql?: string | string[] } | null>(
    renamedFrom ? { message: `Database ${renamedFrom} has been renamed to ${database}.` } : null,
  );
  const [error, setError] = useState<{ message: string; log?: string } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  // Rename
  const [renameTo, setRenameTo] = useState(database);
  const [adjustPrivileges, setAdjustPrivileges] = useState(true);
  // Copy
  const [copyTo, setCopyTo] = useState(database);
  const [copyMode, setCopyMode] = useState<'structure' | 'data' | 'both'>('both');
  const [createDb, setCreateDb] = useState(true);
  const [dropExisting, setDropExisting] = useState(false);
  const [keepAi, setKeepAi] = useState(true);
  const [copyPrivs, setCopyPrivs] = useState(true);
  const [switchTo, setSwitchTo] = useState(false);
  // Confirmation of the planned statements
  const [pendingOp, setPendingOp] = useState<Pending | null>(null);
  const [plan, setPlan] = useState<{ steps: string[]; warnings: string[] } | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'rename' | 'copy' | null>(null);
  const [confirmDrop, setConfirmDrop] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const system = SYSTEM_SCHEMAS.has(database.toLowerCase());

  const changeCollation = () =>
    start(async () => {
      setError(null);
      const res = await alterDatabaseCollationAction({ database, collation: coll });
      if (!res.ok) return setError({ message: res.error });
      setFlash({ message: `Your SQL query has been executed successfully.`, sql: res.data.sql });
      refresh();
    });

  const drop = () =>
    start(async () => {
      setDropError(null);
      const res = await dropDatabasesAction({ names: [database] });
      if (!res.ok) return setDropError(res.error);
      setConfirmDrop(false);
      refresh();
      router.push('/server/databases');
    });

  const call = (op: Pending, dryRun: boolean) =>
    op.kind === 'rename'
      ? renameDatabaseAction({ database, to: op.to, adjustPrivileges: op.adjustPrivileges, dryRun })
      : copyDatabaseAction({ database, to: op.to, mode: op.mode, createDatabase: op.createDatabase, dropExisting: op.dropExisting, keepAutoIncrement: op.keepAutoIncrement, adjustPrivileges: op.adjustPrivileges, dryRun });

  // Step 1: ask the server for the exact statements (read-only), show them for confirmation
  const prepare = (op: Pending) => {
    setBusy(op.kind);
    setError(null);
    start(async () => {
      const res = await call(op, true);
      setBusy(null);
      if (!res.ok) return setError({ message: res.error, log: res.log });
      if (!res.dryRun) return;
      setPlanError(null);
      setPlan({ steps: res.steps, warnings: res.warnings });
      setPendingOp(op);
    });
  };

  // Step 2: run it (the server re-plans against the live schema)
  const execute = () =>
    start(async () => {
      if (!pendingOp) return;
      setPlanError(null);
      const op = pendingOp;
      const res = await call(op, false);
      if (!res.ok) {
        setPendingOp(null);
        setError({ message: res.error, log: res.log });
        refresh();
        return;
      }
      if (res.dryRun) return;
      setPendingOp(null);
      setWarnings(res.warnings);
      refresh();
      if (op.kind === 'rename') {
        router.push(`/db/${enc(op.to)}/operations?renamedFrom=${enc(database)}`);
      } else if (op.switchTo) {
        router.push(`/db/${enc(op.to)}`);
      } else {
        setFlash({ message: `Database ${database} has been copied to ${op.to}. (${(res.elapsedMs / 1000).toFixed(2)} s)`, sql: res.executed });
      }
    });

  return (
    <div className="flex flex-col gap-4">
      {flash && <SuccessMessage message={flash.message} sql={flash.sql} onDismiss={() => setFlash(null)} />}
      {warnings.length > 0 && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          {warnings.map((w) => <p key={w}>{w}</p>)}
        </div>
      )}
      {error && <ErrorMessage sql={error.log}>{error.message}</ErrorMessage>}

      <Panel title="Create new table" icon={<Plus className="h-4 w-4" aria-hidden />}>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            router.push(`/db/${enc(database)}/create-table?name=${enc(name.trim())}&columns=${Math.min(100, Math.max(1, Number(cols) || 1))}`);
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="op-new" className="font-normal">Table name</Label>
            <Input id="op-new" value={name} onChange={(e) => setName(e.target.value)} maxLength={64} className="h-8 w-64" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="op-cols" className="font-normal">Number of columns</Label>
            <Input id="op-cols" type="number" min={1} max={100} value={cols} onChange={(e) => setCols(e.target.value)} className="h-8 w-24" />
          </div>
          <Button type="submit" size="sm" disabled={!name.trim()}>Create</Button>
        </form>
      </Panel>

      {!system && (
        <Panel
          title="Rename database to"
          icon={<PencilLine className="h-4 w-4" aria-hidden />}
          footer={
            <Button
              size="sm"
              disabled={pending || !renameTo.trim() || renameTo.trim() === database}
              onClick={() => prepare({ kind: 'rename', to: renameTo.trim(), adjustPrivileges })}
            >
              {busy === 'rename' && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />} Go
            </Button>
          }
        >
          <div className="flex flex-col gap-3 text-sm">
            <Input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} aria-label="New database name" maxLength={64} className="h-8 w-72 font-mono" />
            <div className="flex items-center gap-2">
              <Checkbox id="rn-priv" checked={adjustPrivileges} onCheckedChange={(v) => setAdjustPrivileges(v === true)} />
              <Label htmlFor="rn-priv" className="font-normal">Adjust privileges</Label>
              <HelpTip label="Adjust privileges" href="/help/databases#database-operations">
                Moves user grants on the old database name to the new one, so users keep their access. Needs UPDATE on the
                mysql system schema; without it the rename still completes, with a warning.
              </HelpTip>
            </div>
            <p className="text-xs text-muted-foreground">
              Tables are moved with RENAME TABLE (no data is copied, so it&apos;s fast even for big tables). Views, triggers,
              procedures, functions and events are recreated in the new database, then the old one is dropped.
            </p>
          </div>
        </Panel>
      )}
      <Panel title="Remove database" icon={<Trash2 className="h-4 w-4" aria-hidden />}>
        {system ? (
          <p className="text-sm text-muted-foreground">System schemas can&apos;t be dropped.</p>
        ) : (
          <button
            type="button"
            className="text-sm font-medium text-destructive hover:underline"
            onClick={() => {
              setDropError(null);
              setConfirmDrop(true);
            }}
          >
            Drop the database (DROP)
          </button>
        )}
      </Panel>

      {!system && (
        <Panel
          title="Copy database to"
          icon={<Copy className="h-4 w-4" aria-hidden />}
          footer={
            <Button
              size="sm"
              disabled={pending || !copyTo.trim() || copyTo.trim() === database}
              onClick={() =>
                prepare({ kind: 'copy', to: copyTo.trim(), mode: copyMode, createDatabase: createDb, dropExisting, keepAutoIncrement: keepAi, adjustPrivileges: copyPrivs, switchTo })
              }
            >
              {busy === 'copy' && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />} Go
            </Button>
          }
        >
          <div className="flex flex-col gap-3 text-sm">
            <Input value={copyTo} onChange={(e) => setCopyTo(e.target.value)} aria-label="Copy to database" maxLength={64} className="h-8 w-72 font-mono" />
            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-2"><input type="radio" name="cp-mode" checked={copyMode === 'structure'} onChange={() => setCopyMode('structure')} /> Structure only</label>
              <label className="flex items-center gap-2"><input type="radio" name="cp-mode" checked={copyMode === 'both'} onChange={() => setCopyMode('both')} /> Structure and data</label>
              <label className="flex items-center gap-2"><input type="radio" name="cp-mode" checked={copyMode === 'data'} onChange={() => setCopyMode('data')} /> Data only</label>
            </div>
            <div className="flex flex-col gap-1.5">
              <Opt id="cp-create" label="CREATE DATABASE before copying" checked={createDb} onChange={setCreateDb} />
              <Opt id="cp-drop" label="Add DROP TABLE / DROP VIEW" checked={dropExisting} onChange={setDropExisting} disabled={copyMode === 'data'} />
              <Opt id="cp-ai" label="Add AUTO_INCREMENT value" checked={keepAi} onChange={setKeepAi} disabled={copyMode === 'data'} />
              <div className="flex items-center gap-2">
                <Opt id="cp-priv" label="Adjust privileges" checked={copyPrivs} onChange={setCopyPrivs} />
                <HelpTip label="Adjust privileges" href="/help/databases#database-operations">
                  Gives users the same grants on the copy that they have on the original. Needs INSERT on the mysql system
                  schema; without it the copy still completes, with a warning.
                </HelpTip>
              </div>
              <Opt id="cp-switch" label="Switch to copied database" checked={switchTo} onChange={setSwitchTo} />
            </div>
            <p className="text-xs text-muted-foreground">
              Data is copied server-side with INSERT … SELECT, so nothing passes through the browser. Large databases can take a while.
            </p>
          </div>
        </Panel>
      )}

      <Panel
        title="Collation"
        icon={<Type className="h-4 w-4" aria-hidden />}
        footer={
          <Button size="sm" onClick={changeCollation} disabled={pending || !coll || coll === collation}>
            {pending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />} Go
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <CollationSelect collations={collations} value={coll} onChange={setColl} aria-label="Database collation" className="w-72" />
          <span className="text-xs text-muted-foreground">
            Changes the default for new tables only. Existing tables keep their collation (change those per table under Operations).
          </span>
        </div>
      </Panel>

      <ConfirmSqlDialog
        open={confirmDrop}
        title="Drop database"
        description={<>You are about to <strong>DESTROY</strong> a complete database!</>}
        sql={[`DROP DATABASE ${quoteId(database)}`]}
        pending={pending}
        error={dropError}
        onConfirm={drop}
        onCancel={() => setConfirmDrop(false)}
      />

      <ConfirmSqlDialog
        open={!!pendingOp && !!plan}
        title={pendingOp?.kind === 'rename' ? `Rename database ${database} to ${pendingOp.to}` : `Copy database ${database} to ${pendingOp?.to ?? ''}`}
        description={
          pendingOp?.kind === 'rename'
            ? <>The old database is dropped at the end, after everything has moved. If a step fails, nothing after it runs.</>
            : <>{plan?.steps.length ?? 0} statements will run on one connection.</>
        }
        sql={plan?.steps ?? []}
        destructive={pendingOp?.kind === 'rename'}
        pending={pending}
        error={planError}
        onConfirm={execute}
        onCancel={() => setPendingOp(null)}
      >
        {plan && plan.warnings.length > 0 && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
            {plan.warnings.map((w) => <p key={w}>{w}</p>)}
          </div>
        )}
      </ConfirmSqlDialog>
    </div>
  );
}

function Opt({ id, label, checked, onChange, disabled }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked && !disabled} onCheckedChange={(v) => onChange(v === true)} disabled={disabled} />
      <Label htmlFor={id} className={disabled ? 'font-normal opacity-50' : 'font-normal'}>{label}</Label>
    </div>
  );
}
