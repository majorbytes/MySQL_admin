'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Copy, Eraser, FolderInput, Loader2, Settings2, Trash2, Wrench } from 'lucide-react';
import {
  copyTableAction, dropTablesAction, emptyTablesAction, renameTableAction, tableMaintenanceAction, tableOptionsAction,
} from '@/app/actions/tables';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmSqlDialog } from '@/components/pma/confirm-sql-dialog';
import { ErrorMessage, Panel, SuccessMessage } from '@/components/pma/panel';
import { ResultRows } from '@/components/pma/result-rows';
import { CollationSelect } from '@/components/server/collation-select';
import { useRefreshSchema } from '@/hooks/use-nav-tables';
import { quoteId } from '@/lib/schema/ddl';
import type { TableSummary } from '@/lib/explorer/types';
import type { CollationInfo } from '@/lib/server/info';
import { cn } from '@/lib/utils';
import { HelpTip } from '@/components/help/help-tip';

const enc = encodeURIComponent;
const cell = 'h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';
type Outcome = { ok: true; message: string; sql: string[]; rows?: Record<string, string>[] } | { ok: false; error: string };
type Maint = 'ANALYZE' | 'CHECK' | 'CHECKSUM' | 'OPTIMIZE' | 'REPAIR';

/** phpMyAdmin's table Operations tab. */
export function TableOperations({
  database,
  table: t,
  databases,
  engines,
  collations,
}: {
  database: string;
  table: TableSummary;
  databases: string[];
  engines: string[];
  collations: CollationInfo[];
}) {
  const router = useRouter();
  const refresh = useRefreshSchema();
  const isTable = t.kind === 'table';
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  // Move
  const [moveDb, setMoveDb] = useState(database);
  const [moveName, setMoveName] = useState(t.name);
  // Options
  const [rename, setRename] = useState(t.name);
  const [comment, setComment] = useState(t.comment);
  const [engine, setEngine] = useState(t.engine ?? '');
  const [collation, setCollation] = useState(t.collation ?? '');
  const [autoInc, setAutoInc] = useState(t.autoIncrement ?? '');
  // Copy
  const [copyDb, setCopyDb] = useState(database);
  const [copyName, setCopyName] = useState(`${t.name}_copy`);
  const [copyMode, setCopyMode] = useState<'structure' | 'both' | 'data'>('both');
  const [switchTo, setSwitchTo] = useState(false);
  // Empty / drop
  const [confirm, setConfirm] = useState<'empty' | 'drop' | null>(null);
  const [fkOff, setFkOff] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const go = (id: string, fn: () => Promise<Outcome & { goto?: string }>) =>
    start(async () => {
      setBusy(id);
      const res = await fn();
      setBusy(null);
      setOutcome(res);
      if (res.ok) {
        refresh();
        if ('goto' in res && res.goto) router.push(res.goto);
      }
      document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    });

  const tableUrl = (db: string, name: string) => `/db/${enc(db)}/tables/${enc(name)}/operations`;

  const move = () =>
    go('move', async () => {
      const res = await renameTableAction({ database, table: t.name, to: moveName.trim(), toDatabase: moveDb });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, message: `Table ${t.name} has been moved to ${moveDb}.${moveName.trim()}.`, sql: res.data.sql, goto: tableUrl(moveDb, moveName.trim()) };
    });

  const saveOptions = () =>
    go('options', async () => {
      const sql: string[] = [];
      const name = rename.trim();
      const changed =
        comment !== t.comment || (engine && engine !== t.engine) || (collation && collation !== t.collation) || (autoInc && autoInc !== t.autoIncrement);
      if (changed) {
        const res = await tableOptionsAction({
          database,
          table: t.name,
          comment,
          engine: engine || undefined,
          collation: collation || undefined,
          autoIncrement: autoInc || undefined,
        });
        if (!res.ok) return { ok: false, error: res.error };
        sql.push(...res.data.sql);
      }
      if (name && name !== t.name) {
        const res = await renameTableAction({ database, table: t.name, to: name });
        if (!res.ok) return { ok: false, error: sql.length ? `Options saved, but the rename failed: ${res.error}` : res.error };
        sql.push(...res.data.sql);
        return { ok: true, message: `Table ${t.name} has been renamed to ${name}.`, sql, goto: tableUrl(database, name) };
      }
      if (!sql.length) return { ok: false, error: 'Nothing changed.' };
      return { ok: true, message: 'Your SQL query has been executed successfully.', sql };
    });

  const copy = () =>
    go('copy', async () => {
      const res = await copyTableAction({ database, table: t.name, to: copyName.trim(), toDatabase: copyDb, mode: copyMode });
      if (!res.ok) return { ok: false, error: res.error };
      return {
        ok: true,
        message: `Table ${database}.${t.name} has been copied to ${copyDb}.${copyName.trim()}.`,
        sql: res.data.sql,
        goto: switchTo ? tableUrl(copyDb, copyName.trim()) : undefined,
      };
    });

  const maintain = (op: Maint) =>
    go(op, async () => {
      const res = await tableMaintenanceAction({ database, tables: [t.name], op });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, message: `Your SQL query has been executed successfully. (${res.data.elapsedMs} ms)`, sql: res.data.sql, rows: res.data.rows };
    });

  const runConfirm = () =>
    start(async () => {
      if (!confirm) return;
      setConfirmError(null);
      const fn = confirm === 'empty' ? emptyTablesAction : dropTablesAction;
      const res = await fn({ database, tables: [t.name], disableForeignKeyChecks: fkOff });
      if (!res.ok) return setConfirmError(res.error);
      const kind = confirm;
      setConfirm(null);
      refresh();
      if (kind === 'drop') router.push(`/db/${enc(database)}`);
      else setOutcome({ ok: true, message: `Table ${t.name} has been emptied.`, sql: res.data.sql });
    });

  const spin = (id: string) => busy === id && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />;
  const verb = isTable ? 'TABLE' : 'VIEW';

  return (
    <div className="flex flex-col gap-4">
      {outcome?.ok && (
        <div className="space-y-2">
          <SuccessMessage message={outcome.message} sql={outcome.sql} onDismiss={() => setOutcome(null)} />
          {outcome.rows && outcome.rows.length > 0 && <ResultRows rows={outcome.rows} />}
        </div>
      )}
      {outcome && !outcome.ok && <ErrorMessage>{outcome.error}</ErrorMessage>}

      <Panel
        title="Move table to (database.table)"
        icon={<FolderInput className="h-4 w-4" aria-hidden />}
        footer={<Button size="sm" onClick={move} disabled={pending || !moveName.trim() || (moveDb === database && moveName.trim() === t.name)}>{spin('move')}Go</Button>}
      >
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select value={moveDb} onChange={(e) => setMoveDb(e.target.value)} aria-label="Target database" className={cn(cell, 'w-56')}>
            {databases.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <span className="font-mono">.</span>
          <Input value={moveName} onChange={(e) => setMoveName(e.target.value)} aria-label="Target table name" maxLength={64} className="h-8 w-64 font-mono" />
        </div>
      </Panel>

      {isTable && (
        <Panel
          title="Table options"
          icon={<Settings2 className="h-4 w-4" aria-hidden />}
          footer={<Button size="sm" onClick={saveOptions} disabled={pending || !rename.trim()}>{spin('options')}Go</Button>}
        >
          <div className="grid max-w-2xl grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
            <Label htmlFor="op-rename" className="font-normal">Rename table to</Label>
            <Input id="op-rename" value={rename} onChange={(e) => setRename(e.target.value)} maxLength={64} className="h-8 font-mono" />
            <Label htmlFor="op-comment" className="font-normal">Table comments</Label>
            <Input id="op-comment" value={comment} onChange={(e) => setComment(e.target.value)} className="h-8" />
            <Label htmlFor="op-engine" className="font-normal">Storage Engine</Label>
            <select id="op-engine" value={engine} onChange={(e) => setEngine(e.target.value)} className={cn(cell, 'w-56')}>
              {!engines.includes(engine) && <option value={engine}>{engine || '—'}</option>}
              {engines.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
            <Label htmlFor="op-coll" className="font-normal">Collation</Label>
            <CollationSelect id="op-coll" collations={collations} value={collation} onChange={setCollation} className="w-72" />
            <Label htmlFor="op-ai" className="font-normal">AUTO_INCREMENT</Label>
            <Input id="op-ai" value={autoInc} onChange={(e) => setAutoInc(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className="h-8 w-40 font-mono" disabled={!t.autoIncrement} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Changing the collation sets the table default for new columns; existing columns keep theirs.</p>
        </Panel>
      )}

      {isTable && (
        <Panel
          title="Copy table to (database.table)"
          icon={<Copy className="h-4 w-4" aria-hidden />}
          footer={<Button size="sm" onClick={copy} disabled={pending || !copyName.trim()}>{spin('copy')}Go</Button>}
        >
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <select value={copyDb} onChange={(e) => setCopyDb(e.target.value)} aria-label="Copy to database" className={cn(cell, 'w-56')}>
                {databases.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <span className="font-mono">.</span>
              <Input value={copyName} onChange={(e) => setCopyName(e.target.value)} aria-label="Copy to table name" maxLength={64} className="h-8 w-64 font-mono" />
            </div>
            <div className="flex flex-wrap gap-5">
              <label className="flex items-center gap-1.5"><input type="radio" name="copy" checked={copyMode === 'structure'} onChange={() => setCopyMode('structure')} /> Structure only</label>
              <label className="flex items-center gap-1.5"><input type="radio" name="copy" checked={copyMode === 'both'} onChange={() => setCopyMode('both')} /> Structure and data</label>
              <label className="flex items-center gap-1.5"><input type="radio" name="copy" checked={copyMode === 'data'} onChange={() => setCopyMode('data')} /> Data only (into an existing table)</label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="op-switch" checked={switchTo} onCheckedChange={(v) => setSwitchTo(v === true)} />
              <Label htmlFor="op-switch" className="font-normal">Switch to copied table</Label>
            </div>
          </div>
        </Panel>
      )}

      {isTable && (
        <Panel title="Table maintenance" icon={<Wrench className="h-4 w-4" aria-hidden />}>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {(
              [
                ['ANALYZE', 'Analyze table'],
                ['CHECK', 'Check table'],
                ['CHECKSUM', 'Checksum table'],
                ['OPTIMIZE', 'Optimize table'],
                ['REPAIR', 'Repair table'],
              ] as [Maint, string][]
            ).map(([op, label]) => (
              <li key={op}>
                <button type="button" className="inline-flex items-center text-link hover:underline disabled:opacity-50" onClick={() => maintain(op)} disabled={pending}>
                  {spin(op)}
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title={`Delete data or ${isTable ? 'table' : 'view'}`} icon={<Trash2 className="h-4 w-4" aria-hidden />}>
        <ul className="space-y-2 text-sm">
          {isTable && (
            <li>
              <button type="button" className="inline-flex items-center gap-1.5 font-medium text-destructive hover:underline" onClick={() => { setConfirmError(null); setFkOff(false); setConfirm('empty'); }}>
                <Eraser className="h-3.5 w-3.5" aria-hidden /> Empty the table (TRUNCATE)
              </button>
            </li>
          )}
          <li>
            <button type="button" className="inline-flex items-center gap-1.5 font-medium text-destructive hover:underline" onClick={() => { setConfirmError(null); setFkOff(false); setConfirm('drop'); }}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete the {isTable ? 'table' : 'view'} (DROP)
            </button>
          </li>
        </ul>
      </Panel>

      <ConfirmSqlDialog
        open={!!confirm}
        title={confirm === 'empty' ? 'Empty table' : `Drop ${isTable ? 'table' : 'view'}`}
        description={<>You are about to <strong>{confirm === 'empty' ? 'TRUNCATE' : 'DESTROY'}</strong> a complete {isTable ? 'table' : 'view'}!</>}
        sql={[
          ...(fkOff ? ['SET FOREIGN_KEY_CHECKS = 0'] : []),
          confirm === 'empty' ? `TRUNCATE TABLE ${quoteId(t.name)}` : `DROP ${verb} ${quoteId(t.name)}`,
          ...(fkOff ? ['SET FOREIGN_KEY_CHECKS = 1'] : []),
        ]}
        pending={pending}
        error={confirmError}
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      >
        <div className="flex items-center gap-2 text-sm">
          <Checkbox id="op-fk" checked={!fkOff} onCheckedChange={(v) => setFkOff(v !== true)} />
          <Label htmlFor="op-fk" className="font-normal">Enable foreign key checks</Label>
          <HelpTip label="Foreign key checks" href="/help/structure#table-operations">
            Clear this to empty or drop tables that other tables reference through foreign keys. Checks are turned off only
            for this operation.
          </HelpTip>
        </div>
      </ConfirmSqlDialog>
    </div>
  );
}
