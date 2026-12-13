'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { dropProgramAction, saveTriggerAction } from '@/app/actions/programs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel, SuccessMessage } from '@/components/pma/panel';
import { useSqlAction } from '@/components/pma/use-sql-action';
import { HelpTip } from '@/components/help/help-tip';
import { cn } from '@/lib/utils';
import type { Dialect } from '@/lib/schema/column-form';
import { TIMINGS, TRIGGER_EVENTS, TriggerSchema, dropSql, triggerSql, type TriggerDef, type TriggerInfo } from '@/lib/schema/programs';
import { BodyEditor, ExportDialog, Field, ProgramDialog, rowLink, selectCls, useSave } from './common';

const enc = encodeURIComponent;

/** Database › Triggers (all tables) or Table › Triggers (`fixedTable`). */
export function TriggersPanel({
  database, triggers, tables, dialect, fixedTable,
}: {
  database: string;
  triggers: TriggerInfo[];
  tables: string[];
  dialect: Dialect;
  fixedTable?: string;
}) {
  const router = useRouter();
  const [edit, setEdit] = useState<{ trigger?: TriggerInfo } | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ sql: string[]; message: string } | null>(null);
  const act = useSqlAction();

  const drop = (t: TriggerInfo) =>
    act.prepare({
      title: `Drop trigger ${t.name}?`,
      description: `Changes to ${t.table} no longer run it.`,
      confirmLabel: 'Drop',
      destructive: true,
      run: (dryRun) => dropProgramAction({ database, kind: 'TRIGGER', name: t.name }, dryRun),
      success: <>The trigger <span className="font-mono">{t.name}</span> has been dropped.</>,
    });

  return (
    <div className="flex flex-col gap-4">
      {saved && <SuccessMessage message={saved.message} sql={saved.sql} onDismiss={() => setSaved(null)} />}
      {act.banner}
      <Panel
        title={
          <span className="inline-flex items-center gap-1.5">
            Triggers
            <HelpTip label="Triggers" href="/help/routines-triggers-events#triggers">
              A trigger runs SQL automatically before or after each row is inserted, updated or deleted in a table. In the
              body, <code>NEW.col</code> is the new value and <code>OLD.col</code> the old one.
            </HelpTip>
          </span>
        }
        bodyClassName="p-0"
        footer={
          <div className="flex w-full justify-end">
            <Button size="sm" variant="outline" className="h-7" onClick={() => setEdit({})} disabled={!tables.length}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Add trigger
            </Button>
          </div>
        }
      >
        {triggers.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">There are no triggers {fixedTable ? 'on this table' : 'in this database'}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="pma-table">
              <thead>
                <tr>
                  <th>Name</th>
                  {!fixedTable && <th>Table</th>}
                  <th>Time</th>
                  <th>Event</th>
                  <th>Definer</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {triggers.map((t) => (
                  <tr key={t.name}>
                    <th scope="row" className="!bg-transparent font-mono text-[13px] font-normal">{t.name}</th>
                    {!fixedTable && (
                      <td className="font-mono text-xs">
                        <Link className="text-link hover:underline" href={`/db/${enc(database)}/tables/${enc(t.table)}/triggers`}>{t.table}</Link>
                      </td>
                    )}
                    <td className="text-xs">{t.timing}</td>
                    <td className="text-xs">{t.event}</td>
                    <td className="font-mono text-xs">{t.definer}</td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <button type="button" className={rowLink} onClick={() => setEdit({ trigger: t })} aria-label={`Edit ${t.name}`}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                        </button>
                        <button type="button" className={rowLink} onClick={() => setExporting(t.name)} aria-label={`Export ${t.name}`}>
                          <Download className="h-3.5 w-3.5" aria-hidden /> Export
                        </button>
                        <button type="button" className={`${rowLink} !text-destructive`} onClick={() => drop(t)} aria-label={`Drop ${t.name}`}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden /> Drop
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {edit && (
        <TriggerDialog
          database={database}
          dialect={dialect}
          tables={tables}
          fixedTable={fixedTable}
          original={edit.trigger}
          onClose={() => setEdit(null)}
          onDone={(d, name) => {
            setEdit(null);
            setSaved({ sql: d.sql, message: edit.trigger ? `Trigger ${name} has been modified.` : `Trigger ${name} has been created.` });
            router.refresh();
          }}
        />
      )}
      {exporting && <ExportDialog database={database} kind="TRIGGER" name={exporting} onClose={() => setExporting(null)} />}
      {act.dialog}
    </div>
  );
}

function TriggerDialog({
  database, dialect, tables, fixedTable, original, onClose, onDone,
}: {
  database: string;
  dialect: Dialect;
  tables: string[];
  fixedTable?: string;
  original?: TriggerInfo;
  onClose: () => void;
  onDone: (d: { sql: string[] }, name: string) => void;
}) {
  const [t, setT] = useState<TriggerDef>(() =>
    original ?? { name: '', table: fixedTable ?? tables[0] ?? '', timing: 'BEFORE', event: 'INSERT', body: 'BEGIN\n  \nEND', definer: '' },
  );
  const set = <K extends keyof TriggerDef>(k: K, v: TriggerDef[K]) => setT((x) => ({ ...x, [k]: v }));
  const parsed = TriggerSchema.safeParse(t);
  let sql: string[] | null = null;
  if (parsed.success) {
    const create = triggerSql(parsed.data);
    if (!original) sql = [create];
    else if (original.name === parsed.data.name && dialect === 'mariadb') sql = [create.replace(/^CREATE /, 'CREATE OR REPLACE ')];
    else sql = [dropSql('TRIGGER', original.name), create];
  }
  const { save, pending, error } = useSave(
    () => saveTriggerAction({ database, original: original?.name, trigger: t }, false),
    (d) => onDone(d, t.name),
  );

  return (
    <ProgramDialog
      title={original ? <>Edit trigger <span className="font-mono">{original.name}</span></> : 'Add trigger'}
      description="Runs for each row. Use NEW.column for the new values (INSERT, UPDATE) and OLD.column for the old ones (UPDATE, DELETE)."
      sql={sql}
      problem={parsed.success ? null : parsed.error.issues[0]?.message ?? null}
      error={error}
      pending={pending}
      saveLabel={original ? 'Save' : 'Create'}
      onSave={save}
      onClose={onClose}
      notes={sql && sql.length > 1 ? <p className="text-xs text-muted-foreground">The old trigger is dropped first. If the new one is refused, the old one is put back automatically.</p> : null}
    >
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Trigger name" htmlFor="tg-name" className="sm:col-span-2">
          <Input id="tg-name" value={t.name} onChange={(e) => set('name', e.target.value)} className="h-8 font-mono text-[13px]" maxLength={64} autoComplete="off" />
        </Field>
        <Field label="Table" htmlFor="tg-table" className="sm:col-span-2">
          <select id="tg-table" value={t.table} disabled={!!fixedTable} onChange={(e) => set('table', e.target.value)} className={cn(selectCls, 'w-full font-mono')}>
            {tables.map((n) => <option key={n}>{n}</option>)}
          </select>
        </Field>
        <Field label="Time" htmlFor="tg-timing">
          <select id="tg-timing" value={t.timing} onChange={(e) => set('timing', e.target.value as TriggerDef['timing'])} className={cn(selectCls, 'w-full')}>
            {TIMINGS.map((x) => <option key={x}>{x}</option>)}
          </select>
        </Field>
        <Field label="Event" htmlFor="tg-event">
          <select id="tg-event" value={t.event} onChange={(e) => set('event', e.target.value as TriggerDef['event'])} className={cn(selectCls, 'w-full')}>
            {TRIGGER_EVENTS.map((x) => <option key={x}>{x}</option>)}
          </select>
        </Field>
        <Field label="Definer" htmlFor="tg-definer" className="sm:col-span-2" hint="Empty: you.">
          <Input id="tg-definer" value={t.definer} onChange={(e) => set('definer', e.target.value)} placeholder="user@host" className="h-8 font-mono text-[13px]" />
        </Field>
      </div>
      <BodyEditor value={t.body} onChange={(v) => set('body', v)} />
      {t.timing === 'AFTER' && /\bSET\s+NEW\./i.test(t.body) && (
        <p className="text-xs text-amber-600 dark:text-amber-400">NEW values can only be changed in a BEFORE trigger.</p>
      )}
    </ProgramDialog>
  );
}
