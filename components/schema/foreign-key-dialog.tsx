'use client';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Plus, X } from 'lucide-react';
import { navTablesAction } from '@/app/actions/server';
import { relationTargetAction, saveForeignKeyAction } from '@/app/actions/relations';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { HelpTip } from '@/components/help/help-tip';
import { cn } from '@/lib/utils';
import {
  FK_ACTIONS, ForeignKeySchema, foreignKeyStatements, type FkAction, type ForeignKey, type RelationColumn, type RelationTarget,
} from '@/lib/schema/foreign-keys';

export const selectCls =
  'h-8 rounded-md border bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

interface Props {
  database: string;
  table: string;
  ownColumns: RelationColumn[];
  databases: string[];
  /** Constraint being edited (dropped and re-added). */
  editing?: ForeignKey;
  /** Pre-filled column (e.g. from the Structure tab). */
  initialColumn?: string;
  onClose: () => void;
  onDone: (r: { sql: string[]; elapsedMs: number }) => void;
}

/** Strips display width and the like so int(11) and int compare equal; keeps unsigned. */
const baseType = (t: string) => t.toLowerCase().replace(/^(tinyint|smallint|mediumint|int|bigint)\(\d+\)/, '$1').replace(/\s+zerofill/, '').trim();

export function ForeignKeyDialog({ database, table, ownColumns, databases, editing, initialColumn, onClose, onDone }: Props) {
  const [name, setName] = useState(editing?.name ?? '');
  const [rows, setRows] = useState<{ col: string; ref: string }[]>(
    editing ? editing.columns.map((c, i) => ({ col: c, ref: editing.refColumns[i] })) : [{ col: initialColumn ?? '', ref: '' }],
  );
  const [refDb, setRefDb] = useState(editing?.refDatabase ?? database);
  const [refTable, setRefTable] = useState(editing?.refTable ?? '');
  const [onDelete, setOnDelete] = useState<FkAction>(editing?.onDelete ?? 'RESTRICT');
  const [onUpdate, setOnUpdate] = useState<FkAction>(editing?.onUpdate ?? 'RESTRICT');
  // Results are keyed by what they were loaded for, so a stale one is never shown
  const [tablesFor, setTablesFor] = useState<{ db: string; list: string[] } | null>(null);
  const [targetFor, setTargetFor] = useState<{ key: string; data: RelationTarget } | null>(null);
  const tables = tablesFor?.db === refDb ? tablesFor.list : null;
  const target = refTable && targetFor?.key === `${refDb}\u0000${refTable}` ? targetFor.data : null;
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    navTablesAction(refDb).then((r) => {
      if (!live) return;
      if (r.ok) setTablesFor({ db: refDb, list: r.data.filter((t) => t.kind === 'table').map((t) => t.name) });
      else setLoadError(r.error);
    });
    return () => {
      live = false;
    };
  }, [refDb]);

  useEffect(() => {
    let live = true;
    if (!refTable) return;
    relationTargetAction(refDb, refTable).then((r) => {
      if (!live) return;
      if (r.ok) {
        setTargetFor({ key: `${refDb}\u0000${refTable}`, data: r.data });
        setLoadError(null);
        // Pick the obvious referenced column: a one-column primary key, else the only unique column
        const pk = r.data.columns.filter((c) => c.primary);
        const uniq = r.data.columns.filter((c) => c.unique);
        const pick = pk.length === 1 ? pk[0] : uniq.length === 1 ? uniq[0] : null;
        setRows((rs) => rs.map((x, i) => (x.ref || i > 0 || !pick ? x : { ...x, ref: pick.name })));
      } else setLoadError(r.error);
    });
    return () => {
      live = false;
    };
  }, [refDb, refTable]);

  const fk: ForeignKey = {
    name: name.trim(),
    columns: rows.map((r) => r.col),
    refDatabase: refDb,
    refTable,
    refColumns: rows.map((r) => r.ref),
    onDelete,
    onUpdate,
  };
  const valid = ForeignKeySchema.safeParse(fk);
  const sql = valid.success ? foreignKeyStatements(database, table, { drop: editing?.name, add: valid.data }) : null;

  const warnings = useMemo(() => {
    const w: string[] = [];
    if (target && target.engine && target.engine.toLowerCase() !== 'innodb') {
      w.push(`${refTable} uses ${target.engine}. Only InnoDB enforces foreign keys; the server will refuse or silently ignore this one.`);
    }
    if (target && rows[0]?.ref) {
      const first = target.columns.find((c) => c.name === rows[0].ref);
      if (first && !first.unique) w.push('The referenced column isn\'t a primary or unique key. MySQL 8.4 refuses this by default; reference a unique column.');
    }
    for (const r of rows) {
      const a = ownColumns.find((c) => c.name === r.col);
      const b = target?.columns.find((c) => c.name === r.ref);
      if (a && b && baseType(a.columnType) !== baseType(b.columnType)) {
        w.push(`${a.name} is ${a.columnType} but ${b.name} is ${b.columnType}. The types must match exactly (including UNSIGNED and length).`);
      }
      if (a && !a.nullable && (onDelete === 'SET NULL' || onUpdate === 'SET NULL')) {
        w.push(`SET NULL needs ${a.name} to allow NULL, and it doesn't.`);
      }
    }
    return w;
  }, [target, rows, ownColumns, onDelete, onUpdate, refTable]);

  async function save() {
    if (!valid.success) return;
    setPending(true);
    setError(null);
    try {
      const r = await saveForeignKeyAction({ database, table, drop: editing?.name, add: valid.data }, false);
      if (r.ok) onDone(r.data);
      else setError(r.error);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  const used = new Set(rows.map((r) => r.col));

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{editing ? <>Edit foreign key <span className="font-mono">{editing.name}</span></> : 'Add foreign key constraint'}</DialogTitle>
          <DialogDescription>
            Rows in <span className="font-mono">{table}</span> may then only use values that exist in the referenced table.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="fk-name" className="h-5">Constraint name</Label>
            <Input id="fk-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="auto-generated if blank" className="h-8 font-mono text-[13px]" maxLength={64} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fk-del" className="inline-flex h-5 items-center gap-1">
              ON DELETE
              <HelpTip label="ON DELETE and ON UPDATE" href="/help/structure#relation-view">
                What happens to rows here when the referenced row is deleted or its key changes. <b>RESTRICT</b> / <b>NO ACTION</b>:
                refuse the change. <b>CASCADE</b>: delete or update these rows too. <b>SET NULL</b>: set the column(s) here to NULL.
              </HelpTip>
            </Label>
            <select id="fk-del" value={onDelete} onChange={(e) => setOnDelete(e.target.value as FkAction)} className={cn(selectCls, 'w-full')}>
              {FK_ACTIONS.map((a) => <option key={a}>{a}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fk-upd" className="h-5">ON UPDATE</Label>
            <select id="fk-upd" value={onUpdate} onChange={(e) => setOnUpdate(e.target.value as FkAction)} className={cn(selectCls, 'w-full')}>
              {FK_ACTIONS.map((a) => <option key={a}>{a}</option>)}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="fk-db">Referenced database</Label>
            <select
              id="fk-db"
              value={refDb}
              onChange={(e) => {
                setRefDb(e.target.value);
                setRefTable('');
                setRows((rs) => rs.map((r) => ({ ...r, ref: '' })));
              }}
              className={cn(selectCls, 'w-full')}
            >
              {databases.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fk-table">Referenced table</Label>
            <select
              id="fk-table"
              value={refTable}
              disabled={!tables}
              onChange={(e) => {
                setRefTable(e.target.value);
                setRows((rs) => rs.map((r) => ({ ...r, ref: '' })));
              }}
              className={cn(selectCls, 'w-full')}
            >
              <option value="">{tables ? 'Choose a table…' : 'Loading…'}</option>
              {tables?.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)_2rem] items-center gap-2 text-[13px] font-medium">
            <span>Column in {table}</span>
            <span />
            <span>Referenced column{refTable && <> in {refTable}</>}</span>
            <span />
          </div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)_2rem] items-center gap-2">
              <select
                aria-label={`Column ${i + 1}`}
                value={r.col}
                onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, col: e.target.value } : x)))}
                className={cn(selectCls, 'w-full font-mono')}
              >
                <option value="">Choose…</option>
                {ownColumns.filter((c) => c.name === r.col || !used.has(c.name)).map((c) => (
                  <option key={c.name} value={c.name}>{c.name} ({c.columnType})</option>
                ))}
              </select>
              <span className="text-center text-muted-foreground">→</span>
              <select
                aria-label={`Referenced column ${i + 1}`}
                value={r.ref}
                disabled={!target}
                onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, ref: e.target.value } : x)))}
                className={cn(selectCls, 'w-full font-mono')}
              >
                <option value="">{refTable ? (target ? 'Choose…' : 'Loading…') : 'Choose a table first'}</option>
                {target?.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.columnType}){c.unique ? ' · key' : c.indexed ? ' · indexed' : ''}
                  </option>
                ))}
              </select>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                disabled={rows.length === 1}
                onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                aria-label={`Remove column ${i + 1}`}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          {rows.length < ownColumns.length && rows.length < 16 && (
            <button type="button" className="inline-flex items-center gap-1 text-[13px] text-link hover:underline" onClick={() => setRows((rs) => [...rs, { col: '', ref: '' }])}>
              <Plus className="h-3.5 w-3.5" aria-hidden /> Add column
            </button>
          )}
        </div>

        {(warnings.length > 0 || loadError) && (
          <ul className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[13px]">
            {loadError && <li className="text-destructive">{loadError}</li>}
            {warnings.map((w) => (
              <li key={w} className="flex gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                {w}
              </li>
            ))}
          </ul>
        )}

        <div className="space-y-1.5">
          <Label>SQL that will run</Label>
          <pre className="pma-sql min-h-10 whitespace-pre-wrap">
            {sql ? sql.map((s) => `${s};`).join('\n') : <span className="text-muted-foreground">Choose the columns and the referenced table.</span>}
          </pre>
          {editing && sql && sql.length > 1 && (
            <p className="text-xs text-muted-foreground">
              The old constraint is dropped first. If the new one is refused, the table is left without it; the error tells you why.
            </p>
          )}
        </div>

        {error && <p role="alert" className="whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button onClick={save} disabled={!sql || pending}>
            {pending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
            {editing ? 'Save constraint' : 'Add constraint'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
