'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Download, Loader2, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { dropProgramAction, executeRoutineAction, saveRoutineAction, type ResultSet } from '@/app/actions/programs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Panel, SuccessMessage } from '@/components/pma/panel';
import { useSqlAction } from '@/components/pma/use-sql-action';
import { HelpTip } from '@/components/help/help-tip';
import { cn } from '@/lib/utils';
import type { Dialect } from '@/lib/schema/column-form';
import {
  DATA_ACCESS, PARAM_MODES, RoutineSchema, SECURITY, dropSql, routineSql, type RoutineDef, type RoutineInfo,
} from '@/lib/schema/programs';
import { BodyEditor, ExportDialog, Field, ProgramDialog, rowLink, selectCls, useSave } from './common';

type Saved = { sql: string[]; elapsedMs: number; message: string };

export function RoutinesPanel({ database, routines, dialect }: { database: string; routines: RoutineInfo[]; dialect: Dialect }) {
  const router = useRouter();
  const [edit, setEdit] = useState<{ routine?: RoutineInfo } | null>(null);
  const [exporting, setExporting] = useState<RoutineInfo | null>(null);
  const [running, setRunning] = useState<RoutineInfo | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const act = useSqlAction();

  const drop = (r: RoutineInfo) =>
    act.prepare({
      title: `Drop ${r.type.toLowerCase()} ${r.name}?`,
      description: 'Programs and other routines that call it will fail until it is re-created.',
      confirmLabel: 'Drop',
      destructive: true,
      run: (dryRun) => dropProgramAction({ database, kind: r.type, name: r.name }, dryRun),
      success: <>The {r.type.toLowerCase()} <span className="font-mono">{r.name}</span> has been dropped.</>,
    });

  return (
    <div className="flex flex-col gap-4">
      {saved && <SuccessMessage message={saved.message} sql={saved.sql} onDismiss={() => setSaved(null)} />}
      {act.banner}
      <Panel
        title={
          <span className="inline-flex items-center gap-1.5">
            Routines
            <HelpTip label="Routines" href="/help/routines-triggers-events#routines">
              Stored procedures and functions are SQL programs kept in the database. Call a procedure with{' '}
              <code>CALL name(…)</code>; use a function inside any query, like a built-in one.
            </HelpTip>
          </span>
        }
        bodyClassName="p-0"
        footer={
          <div className="flex w-full justify-end">
            <Button size="sm" variant="outline" className="h-7" onClick={() => setEdit({})}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Add routine
            </Button>
          </div>
        }
      >
        {routines.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">There are no routines in this database.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="pma-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Parameters</th>
                  <th>Returns</th>
                  <th>Definer</th>
                  <th>Modified</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {routines.map((r) => (
                  <tr key={`${r.type}:${r.name}`}>
                    <th scope="row" className="!bg-transparent font-mono text-[13px] font-normal" title={r.comment || undefined}>{r.name}</th>
                    <td className="text-xs">{r.type}</td>
                    <td className="max-w-80 font-mono text-xs">
                      {r.params.length ? r.params.map((p) => `${r.type === 'PROCEDURE' ? `${p.mode} ` : ''}${p.name} ${p.type}`).join(', ') : <span className="text-muted-foreground">none</span>}
                    </td>
                    <td className="font-mono text-xs">{r.returns}</td>
                    <td className="font-mono text-xs">{r.definer}</td>
                    <td className="whitespace-nowrap text-xs text-muted-foreground">{r.modified}</td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          className={rowLink}
                          disabled={r.body === null}
                          title={r.body === null ? "The server doesn't show you this routine's body" : undefined}
                          onClick={() => setEdit({ routine: r })}
                          aria-label={`Edit ${r.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                        </button>
                        <button type="button" className={rowLink} onClick={() => setRunning(r)} aria-label={`Execute ${r.name}`}>
                          <Play className="h-3.5 w-3.5" aria-hidden /> Execute
                        </button>
                        <button type="button" className={rowLink} onClick={() => setExporting(r)} aria-label={`Export ${r.name}`}>
                          <Download className="h-3.5 w-3.5" aria-hidden /> Export
                        </button>
                        <button type="button" className={`${rowLink} !text-destructive`} onClick={() => drop(r)} aria-label={`Drop ${r.name}`}>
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
        <RoutineDialog
          database={database}
          dialect={dialect}
          original={edit.routine}
          onClose={() => setEdit(null)}
          onDone={(d, name) => {
            setEdit(null);
            setSaved({ ...d, message: edit.routine ? `Routine ${name} has been modified.` : `Routine ${name} has been created.` });
            router.refresh();
          }}
        />
      )}
      {exporting && <ExportDialog database={database} kind={exporting.type} name={exporting.name} onClose={() => setExporting(null)} />}
      {running && <ExecuteDialog database={database} routine={running} onClose={() => setRunning(null)} />}
      {act.dialog}
    </div>
  );
}

const TEMPLATE = 'BEGIN\n  \nEND';

function RoutineDialog({
  database, dialect, original, onClose, onDone,
}: {
  database: string;
  dialect: Dialect;
  original?: RoutineInfo;
  onClose: () => void;
  onDone: (d: { sql: string[]; elapsedMs: number }, name: string) => void;
}) {
  const [r, setR] = useState<RoutineDef>(() =>
    original
      ? { ...original, body: original.body ?? '' }
      : {
          name: '', type: 'PROCEDURE', params: [], returns: '', body: TEMPLATE, deterministic: false,
          dataAccess: 'CONTAINS SQL', security: 'DEFINER', comment: '', definer: '',
        },
  );
  const set = <K extends keyof RoutineDef>(k: K, v: RoutineDef[K]) => setR((x) => ({ ...x, [k]: v }));
  const setParam = (i: number, p: Partial<RoutineDef['params'][number]>) => set('params', r.params.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const parsed = RoutineSchema.safeParse(r);
  let sql: string[] | null = null;
  if (parsed.success) {
    const create = routineSql(parsed.data);
    if (!original) sql = [create];
    else if (original.type === parsed.data.type && original.name === parsed.data.name && dialect === 'mariadb') sql = [create.replace(/^CREATE /, 'CREATE OR REPLACE ')];
    else sql = [dropSql(original.type, original.name), create];
  }
  const { save, pending, error } = useSave(
    () => saveRoutineAction({ database, original: original && { name: original.name, type: original.type }, routine: r }, false),
    (d) => onDone(d, r.name),
  );

  return (
    <ProgramDialog
      title={original ? <>Edit routine <span className="font-mono">{original.name}</span></> : 'Add routine'}
      description={<>In database <span className="font-mono">{database}</span>. The body is plain SQL: no DELIMITER needed.</>}
      sql={sql}
      problem={parsed.success ? null : parsed.error.issues[0]?.message ?? null}
      error={error}
      pending={pending}
      saveLabel={original ? 'Save' : 'Create'}
      onSave={save}
      onClose={onClose}
      notes={
        sql && sql.length > 1 ? (
          <p className="text-xs text-muted-foreground">MySQL has no CREATE OR REPLACE for routines, so the old one is dropped first. If the new definition is refused, the old one is put back automatically.</p>
        ) : null
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Routine name" htmlFor="rt-name">
          <Input id="rt-name" value={r.name} onChange={(e) => set('name', e.target.value)} className="h-8 font-mono text-[13px]" maxLength={64} autoComplete="off" />
        </Field>
        <Field label="Type" htmlFor="rt-type">
          <select id="rt-type" value={r.type} onChange={(e) => set('type', e.target.value as RoutineDef['type'])} className={cn(selectCls, 'w-full')}>
            <option>PROCEDURE</option>
            <option>FUNCTION</option>
          </select>
        </Field>
        {r.type === 'FUNCTION' && (
          <Field label="Return type" htmlFor="rt-returns">
            <Input id="rt-returns" value={r.returns} onChange={(e) => set('returns', e.target.value)} placeholder="e.g. DECIMAL(10,2)" className="h-8 font-mono text-[13px]" />
          </Field>
        )}
      </div>

      <div className="space-y-2">
        <span className="text-sm font-medium">Parameters</span>
        {r.params.map((p, i) => (
          <div key={i} className="grid grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2">
            {r.type === 'PROCEDURE' ? (
              <select aria-label={`Direction of parameter ${i + 1}`} value={p.mode} onChange={(e) => setParam(i, { mode: e.target.value as (typeof PARAM_MODES)[number] })} className={selectCls}>
                {PARAM_MODES.map((m) => <option key={m}>{m}</option>)}
              </select>
            ) : (
              <span className="text-xs text-muted-foreground">IN</span>
            )}
            <Input aria-label={`Name of parameter ${i + 1}`} value={p.name} onChange={(e) => setParam(i, { name: e.target.value })} placeholder="name" className="h-8 font-mono text-[13px]" />
            <Input aria-label={`Type of parameter ${i + 1}`} value={p.type} onChange={(e) => setParam(i, { type: e.target.value })} placeholder="e.g. INT UNSIGNED" className="h-8 font-mono text-[13px]" />
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => set('params', r.params.filter((_, j) => j !== i))} aria-label={`Remove parameter ${i + 1}`}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
        <button type="button" className={rowLink} onClick={() => set('params', [...r.params, { mode: 'IN', name: '', type: '' }])}>
          <Plus className="h-3.5 w-3.5" aria-hidden /> Add parameter
        </button>
      </div>

      <BodyEditor value={r.body} onChange={(v) => set('body', v)} />

      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Data access" htmlFor="rt-access">
          <select id="rt-access" value={r.dataAccess} onChange={(e) => set('dataAccess', e.target.value as RoutineDef['dataAccess'])} className={cn(selectCls, 'w-full')}>
            {DATA_ACCESS.map((a) => <option key={a}>{a}</option>)}
          </select>
        </Field>
        <Field
          label={
            <>
              Security type
              <HelpTip label="Security type" href="/help/routines-triggers-events#routines">
                DEFINER runs the routine with the privileges of its definer (so users can do exactly what it does, no
                more). INVOKER uses the privileges of whoever calls it.
              </HelpTip>
            </>
          }
          htmlFor="rt-sec"
        >
          <select id="rt-sec" value={r.security} onChange={(e) => set('security', e.target.value as RoutineDef['security'])} className={cn(selectCls, 'w-full')}>
            {SECURITY.map((a) => <option key={a}>{a}</option>)}
          </select>
        </Field>
        <Field label="Definer" htmlFor="rt-definer" hint="Empty: you. Another account needs extra privileges.">
          <Input id="rt-definer" value={r.definer} onChange={(e) => set('definer', e.target.value)} placeholder="user@host" className="h-8 font-mono text-[13px]" />
        </Field>
        <Field label="Deterministic">
          <label className="flex h-8 items-center gap-2 text-[13px]">
            <Checkbox checked={r.deterministic} onCheckedChange={(v) => set('deterministic', v === true)} />
            Same input, same result
          </label>
        </Field>
      </div>
      <Field label="Comment" htmlFor="rt-comment">
        <Input id="rt-comment" value={r.comment} onChange={(e) => set('comment', e.target.value)} className="h-8 text-[13px]" maxLength={1024} />
      </Field>
    </ProgramDialog>
  );
}

function ExecuteDialog({ database, routine, onClose }: { database: string; routine: RoutineInfo; onClose: () => void }) {
  const inputs = routine.params.map((p, i) => ({ ...p, i })).filter((p) => routine.type === 'FUNCTION' || p.mode !== 'OUT');
  const [values, setValues] = useState<(string | null)[]>(routine.params.map(() => ''));
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ sql: string[]; sets: ResultSet[]; affectedRows: number | null; elapsedMs: number } | { error: string } | null>(null);

  async function run() {
    setPending(true);
    setResult(null);
    try {
      const r = await executeRoutineAction({ database, name: routine.name, type: routine.type, args: values });
      setResult(r.ok ? r.data : { error: r.error });
    } catch (e) {
      setResult({ error: (e as Error).message });
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Execute {routine.type.toLowerCase()} <span className="font-mono">{routine.name}</span></DialogTitle>
          <DialogDescription>
            {routine.type === 'PROCEDURE' ? 'Runs CALL with these values. OUT parameters are shown after it finishes.' : 'Runs SELECT with these values.'} It runs for real: a procedure that changes data changes it.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          {inputs.length === 0 && <p className="text-sm text-muted-foreground">This routine takes no input values.</p>}
          {inputs.map((p) => (
            <div key={p.i} className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2">
              <label htmlFor={`ex-${p.i}`} className="truncate font-mono text-[13px]">
                {p.name} <span className="text-xs text-muted-foreground">{p.type}</span>
              </label>
              <Input
                id={`ex-${p.i}`}
                value={values[p.i] ?? ''}
                disabled={values[p.i] === null}
                onChange={(e) => setValues((v) => v.map((x, j) => (j === p.i ? e.target.value : x)))}
                className="h-8 font-mono text-[13px]"
              />
              <label className="flex items-center gap-1.5 text-xs">
                <Checkbox
                  checked={values[p.i] === null}
                  onCheckedChange={(c) => setValues((v) => v.map((x, j) => (j === p.i ? (c === true ? null : '') : x)))}
                />
                NULL
              </label>
            </div>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Close</Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <Play className="mr-1 h-4 w-4" aria-hidden />} Go
            </Button>
          </DialogFooter>
        </form>
        {result && 'error' in result && (
          <p role="alert" className="whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{result.error}</p>
        )}
        {result && 'sets' in result && (
          <div className="space-y-3" data-testid="execute-result">
            <SuccessMessage
              message={`Executed in ${result.elapsedMs} ms${result.affectedRows !== null ? `; ${result.affectedRows} row(s) affected` : ''}.`}
              sql={result.sql}
            />
            {result.sets.map((s, i) => (
              <div key={i} className="overflow-x-auto rounded-md border">
                <table className="pma-table min-w-0">
                  <thead>
                    <tr>{s.columns.map((c) => <th key={c}>{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {s.rows.map((row, j) => (
                      <tr key={j}>{row.map((v, k) => <td key={k} className={cn('font-mono text-xs', v === 'NULL' && 'italic text-muted-foreground')}>{v}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
                {s.truncated && <p className="border-t px-2 py-1 text-xs text-muted-foreground">Showing the first 1,000 rows.</p>}
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
