'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CirclePause, CirclePlay, Download, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { dropProgramAction, saveEventAction, setEventSchedulerAction, setEventStatusAction } from '@/app/actions/programs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Panel, SuccessMessage } from '@/components/pma/panel';
import { useSqlAction } from '@/components/pma/use-sql-action';
import { HelpTip } from '@/components/help/help-tip';
import { cn } from '@/lib/utils';
import { EventSchema, INTERVAL_UNITS, eventAlterSql, eventCreateSql, type EventInfo, type EventInput } from '@/lib/schema/programs';
import { BodyEditor, ExportDialog, Field, ProgramDialog, rowLink, selectCls, useSave } from './common';

const schedule = (e: EventInfo) =>
  e.schedule === 'AT'
    ? `AT ${e.at}`
    : `EVERY ${e.every} ${e.unit}${e.starts ? ` from ${e.starts}` : ''}${e.ends ? ` until ${e.ends}` : ''}`;

export function EventsPanel({ database, events, scheduler }: { database: string; events: EventInfo[]; scheduler: string }) {
  const router = useRouter();
  const [edit, setEdit] = useState<{ event?: EventInfo } | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ sql: string[]; message: string } | null>(null);
  const act = useSqlAction();
  const on = scheduler === 'ON' || scheduler === '1';

  const toggle = (e: EventInfo) =>
    act.prepare({
      title: `${e.status === 'ENABLE' ? 'Disable' : 'Enable'} event ${e.name}`,
      confirmLabel: e.status === 'ENABLE' ? 'Disable' : 'Enable',
      run: (dryRun) => setEventStatusAction({ database, name: e.name, enable: e.status !== 'ENABLE' }, dryRun),
      success: <>The event <span className="font-mono">{e.name}</span> has been {e.status === 'ENABLE' ? 'disabled' : 'enabled'}.</>,
    });

  const drop = (e: EventInfo) =>
    act.prepare({
      title: `Drop event ${e.name}?`,
      confirmLabel: 'Drop',
      destructive: true,
      run: (dryRun) => dropProgramAction({ database, kind: 'EVENT', name: e.name }, dryRun),
      success: <>The event <span className="font-mono">{e.name}</span> has been dropped.</>,
    });

  const scheduleToggle = () =>
    act.prepare({
      title: `Turn the event scheduler ${on ? 'off' : 'on'}`,
      description: on
        ? 'No event in any database runs until it is turned on again.'
        : 'Enabled events in every database start running on their schedules. The setting lasts until the server restarts; to keep it, set event_scheduler=ON in the server configuration.',
      confirmLabel: on ? 'Turn off' : 'Turn on',
      destructive: on,
      run: (dryRun) => setEventSchedulerAction({ on: !on }, dryRun),
      success: <>The event scheduler is now {on ? 'off' : 'on'}.</>,
    });

  return (
    <div className="flex flex-col gap-4">
      {saved && <SuccessMessage message={saved.message} sql={saved.sql} onDismiss={() => setSaved(null)} />}
      {act.banner}
      <div
        className={cn(
          'flex flex-wrap items-center gap-3 rounded-md border px-3 py-2 text-sm',
          on ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-amber-500/40 bg-amber-500/10',
        )}
      >
        <Power className={cn('h-4 w-4', on ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400')} aria-hidden />
        <span className="flex-1">
          Event scheduler status: <b>{scheduler || 'unknown'}</b>.{' '}
          {!on && <>Events don&apos;t run while it is off.</>}
        </span>
        {scheduler !== 'DISABLED' && (
          <Button size="sm" variant="outline" className="h-7" onClick={scheduleToggle} disabled={act.preparing}>
            Turn {on ? 'off' : 'on'}
          </Button>
        )}
        {scheduler === 'DISABLED' && <span className="text-xs text-muted-foreground">Disabled in the server configuration; it can&apos;t be turned on at runtime.</span>}
      </div>

      <Panel
        title={
          <span className="inline-flex items-center gap-1.5">
            Events
            <HelpTip label="Events" href="/help/routines-triggers-events#events">
              An event is SQL the server runs on a schedule: once at a given time, or every N minutes, hours, days… Times
              are in the server&apos;s time zone.
            </HelpTip>
          </span>
        }
        bodyClassName="p-0"
        footer={
          <div className="flex w-full justify-end">
            <Button size="sm" variant="outline" className="h-7" onClick={() => setEdit({})}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Add event
            </Button>
          </div>
        }
      >
        {events.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">There are no events in this database.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="pma-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Status</th>
                  <th>Schedule</th>
                  <th>Last run</th>
                  <th>Definer</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.name}>
                    <th scope="row" className="!bg-transparent font-mono text-[13px] font-normal" title={e.comment || undefined}>{e.name}</th>
                    <td className={cn('text-xs', e.status === 'ENABLE' ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>{e.serverStatus}</td>
                    <td className="font-mono text-xs">{schedule(e)}</td>
                    <td className="whitespace-nowrap text-xs text-muted-foreground">{e.lastExecuted ?? 'never'}</td>
                    <td className="font-mono text-xs">{e.definer}</td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <button type="button" className={rowLink} onClick={() => setEdit({ event: e })} aria-label={`Edit ${e.name}`}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                        </button>
                        <button type="button" className={rowLink} onClick={() => toggle(e)} aria-label={`${e.status === 'ENABLE' ? 'Disable' : 'Enable'} ${e.name}`}>
                          {e.status === 'ENABLE' ? <CirclePause className="h-3.5 w-3.5" aria-hidden /> : <CirclePlay className="h-3.5 w-3.5" aria-hidden />}
                          {e.status === 'ENABLE' ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" className={rowLink} onClick={() => setExporting(e.name)} aria-label={`Export ${e.name}`}>
                          <Download className="h-3.5 w-3.5" aria-hidden /> Export
                        </button>
                        <button type="button" className={`${rowLink} !text-destructive`} onClick={() => drop(e)} aria-label={`Drop ${e.name}`}>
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
        <EventDialog
          database={database}
          original={edit.event}
          onClose={() => setEdit(null)}
          onDone={(d, name) => {
            setEdit(null);
            setSaved({ sql: d.sql, message: `${edit.event ? `Event ${name} has been modified.` : `Event ${name} has been created.`}${d.notice ? ` ${d.notice}` : ''}` });
            router.refresh();
          }}
        />
      )}
      {exporting && <ExportDialog database={database} kind="EVENT" name={exporting} onClose={() => setExporting(null)} />}
      {act.dialog}
    </div>
  );
}

/** 'YYYY-MM-DD HH:MM:SS' ↔ the datetime-local input's 'YYYY-MM-DDTHH:MM:SS'. */
const toLocal = (s: string) => s.replace(' ', 'T');

function EventDialog({
  database, original, onClose, onDone,
}: {
  database: string;
  original?: EventInfo;
  onClose: () => void;
  onDone: (d: { sql: string[]; notice?: string }, name: string) => void;
}) {
  const [e, setE] = useState<EventInput>(() =>
    original
      ? { ...original }
      : {
          name: '', status: 'ENABLE', schedule: 'EVERY', at: '', every: 1, unit: 'DAY', starts: '', ends: '', preserve: false,
          body: 'BEGIN\n  \nEND', comment: '', definer: '',
        },
  );
  const set = <K extends keyof EventInput>(k: K, v: EventInput[K]) => setE((x) => ({ ...x, [k]: v }));
  const parsed = EventSchema.safeParse(e);
  const sql = parsed.success ? [original ? eventAlterSql(original.name, parsed.data) : eventCreateSql(parsed.data)] : null;
  const { save, pending, error } = useSave(
    () => saveEventAction({ database, original: original?.name, event: e }, false),
    (d) => onDone(d, String(e.name)),
  );
  const stampInput = (id: string, k: 'at' | 'starts' | 'ends', label: string) => (
    <Field label={label} htmlFor={id}>
      <Input
        id={id}
        type="datetime-local"
        step={1}
        value={toLocal(String(e[k] ?? ''))}
        onChange={(ev) => set(k, ev.target.value)}
        className="h-8 text-[13px]"
      />
    </Field>
  );

  return (
    <ProgramDialog
      title={original ? <>Edit event <span className="font-mono">{original.name}</span></> : 'Add event'}
      description="Times are in the server's time zone."
      sql={sql}
      problem={parsed.success ? null : parsed.error.issues[0]?.message ?? null}
      error={error}
      pending={pending}
      saveLabel={original ? 'Save' : 'Create'}
      onSave={save}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Event name" htmlFor="ev-name" className="sm:col-span-2">
          <Input id="ev-name" value={String(e.name)} onChange={(ev) => set('name', ev.target.value)} className="h-8 font-mono text-[13px]" maxLength={64} autoComplete="off" />
        </Field>
        <Field label="Status" htmlFor="ev-status">
          <select id="ev-status" value={e.status} onChange={(ev) => set('status', ev.target.value as EventInput['status'])} className={cn(selectCls, 'w-full')}>
            <option value="ENABLE">Enabled</option>
            <option value="DISABLE">Disabled</option>
          </select>
        </Field>
        <Field label="Event type" htmlFor="ev-type">
          <select id="ev-type" value={e.schedule} onChange={(ev) => set('schedule', ev.target.value as EventInput['schedule'])} className={cn(selectCls, 'w-full')}>
            <option value="EVERY">RECURRING</option>
            <option value="AT">ONE TIME</option>
          </select>
        </Field>
        {e.schedule === 'AT' ? (
          stampInput('ev-at', 'at', 'Execute at')
        ) : (
          <>
            <Field label="Execute every" htmlFor="ev-every">
              <div className="flex gap-2">
                <Input id="ev-every" type="number" min={1} value={String(e.every)} onChange={(ev) => set('every', ev.target.value)} className="h-8 w-20 text-[13px]" />
                <select aria-label="Interval unit" value={e.unit} onChange={(ev) => set('unit', ev.target.value as EventInput['unit'])} className={cn(selectCls, 'flex-1')}>
                  {INTERVAL_UNITS.map((u) => <option key={u}>{u}</option>)}
                </select>
              </div>
            </Field>
            {stampInput('ev-starts', 'starts', 'Start (optional)')}
            {stampInput('ev-ends', 'ends', 'End (optional)')}
          </>
        )}
        <Field label="On completion">
          <label className="flex h-8 items-center gap-2 text-[13px]">
            <Checkbox checked={!!e.preserve} onCheckedChange={(v) => set('preserve', v === true)} />
            Preserve
            <HelpTip label="On completion preserve" href="/help/routines-triggers-events#events">
              Without Preserve, the server drops a one-time event after it runs, and a recurring one after its end time.
            </HelpTip>
          </label>
        </Field>
        <Field label="Definer" htmlFor="ev-definer" hint="Empty: you.">
          <Input id="ev-definer" value={String(e.definer ?? '')} onChange={(ev) => set('definer', ev.target.value)} placeholder="user@host" className="h-8 font-mono text-[13px]" />
        </Field>
        <Field label="Comment" htmlFor="ev-comment" className="sm:col-span-2">
          <Input id="ev-comment" value={String(e.comment ?? '')} onChange={(ev) => set('comment', ev.target.value)} className="h-8 text-[13px]" maxLength={1024} />
        </Field>
      </div>
      <BodyEditor value={String(e.body)} onChange={(v) => set('body', v)} />
    </ProgramDialog>
  );
}
