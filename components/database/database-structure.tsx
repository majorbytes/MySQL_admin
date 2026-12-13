'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import {
  Columns3, Eraser, Eye, PencilRuler, Plus, Search, Table2, Trash2,
} from 'lucide-react';
import { dropTablesAction, emptyTablesAction, tableMaintenanceAction } from '@/app/actions/tables';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmSqlDialog } from '@/components/pma/confirm-sql-dialog';
import { ErrorMessage, Panel, SuccessMessage } from '@/components/pma/panel';
import { ResultRows } from '@/components/pma/result-rows';
import { useRefreshSchema } from '@/hooks/use-nav-tables';
import { formatBytes, formatInt } from '@/lib/explorer/format';
import { quoteId } from '@/lib/schema/ddl';
import type { TableSummary } from '@/lib/explorer/types';
import { HelpTip } from '@/components/help/help-tip';

const enc = encodeURIComponent;
type Bulk = 'export' | 'empty' | 'drop' | 'CHECK' | 'ANALYZE' | 'OPTIMIZE' | 'REPAIR' | 'CHECKSUM';
const BULK_LABELS: [Bulk, string][] = [
  ['export', 'Export'],
  ['empty', 'Empty'],
  ['drop', 'Drop'],
  ['CHECK', 'Check table'],
  ['OPTIMIZE', 'Optimize table'],
  ['REPAIR', 'Repair table'],
  ['ANALYZE', 'Analyze table'],
  ['CHECKSUM', 'Checksum table'],
];

interface Pending {
  kind: 'empty' | 'drop';
  tables: TableSummary[];
}

/** phpMyAdmin's database Structure tab: table list with per-table actions and bulk "With selected". */
export function DatabaseStructure({ database, tables }: { database: string; tables: TableSummary[] }) {
  const router = useRouter();
  const refresh = useRefreshSchema();
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [fkOff, setFkOff] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ message: string; sql: string[]; rows?: Record<string, string>[] } | null>(null);
  const [error, setError] = useState<{ message: string; sql?: string } | null>(null);
  const [pending, start] = useTransition();
  const [newName, setNewName] = useState('');
  const [newCols, setNewCols] = useState('4');

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? tables.filter((t) => t.name.toLowerCase().includes(q)) : tables;
  }, [tables, filter]);
  const allChecked = visible.length > 0 && visible.every((t) => selected.has(t.name));
  const sum = tables.reduce(
    (s, t) => ({
      rows: s.rows + (t.rowEstimate ?? 0),
      size: s.size + (t.dataBytes ?? 0) + (t.indexBytes ?? 0),
      overhead: s.overhead + (t.dataFree ?? 0),
    }),
    { rows: 0, size: 0, overhead: 0 },
  );
  const engines = new Set(tables.filter((t) => t.engine).map((t) => t.engine));
  const collations = new Set(tables.filter((t) => t.collation).map((t) => t.collation));

  const ask = (kind: Pending['kind'], list: TableSummary[]) => {
    setConfirmError(null);
    setFkOff(false);
    setConfirm({ kind, tables: list });
  };

  const run = () =>
    start(async () => {
      if (!confirm) return;
      const names = confirm.tables.map((t) => t.name);
      const fn = confirm.kind === 'empty' ? emptyTablesAction : dropTablesAction;
      const res = await fn({ database, tables: names, disableForeignKeyChecks: fkOff });
      if (!res.ok) return setConfirmError(res.error);
      setConfirm(null);
      setSelected(new Set());
      setError(null);
      setFlash({
        message:
          confirm.kind === 'empty'
            ? `${names.length === 1 ? `Table ${names[0]} has` : `${names.length} tables have`} been emptied.`
            : `${names.length === 1 ? `Table ${names[0]} has` : `${names.length} tables have`} been dropped.`,
        sql: res.data.sql,
      });
      refresh();
    });

  const bulk = (op: Bulk) => {
    const list = tables.filter((t) => selected.has(t.name));
    if (!list.length) return;
    if (op === 'export') {
      router.push(`/db/${enc(database)}/export?tables=${enc(JSON.stringify(list.map((t) => t.name)))}`);
    } else if (op === 'empty' || op === 'drop') {
      ask(op, op === 'empty' ? list.filter((t) => t.kind === 'table') : list);
    } else {
      start(async () => {
        const res = await tableMaintenanceAction({ database, tables: list.map((t) => t.name), op });
        if (!res.ok) {
          setFlash(null);
          return setError({ message: res.error });
        }
        setError(null);
        setFlash({ message: `Your SQL query has been executed successfully. (${res.data.elapsedMs} ms)`, sql: res.data.sql, rows: res.data.rows });
        refresh();
      });
    }
  };

  const confirmSql = confirm
    ? [
        ...(fkOff ? ['SET FOREIGN_KEY_CHECKS = 0'] : []),
        ...confirm.tables.map((t) =>
          confirm.kind === 'empty' ? `TRUNCATE TABLE ${quoteId(t.name)}` : `${t.kind === 'table' ? 'DROP TABLE' : 'DROP VIEW'} ${quoteId(t.name)}`,
        ),
        ...(fkOff ? ['SET FOREIGN_KEY_CHECKS = 1'] : []),
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      {flash && (
        <div className="space-y-2">
          <SuccessMessage message={flash.message} sql={flash.sql} onDismiss={() => setFlash(null)} />
          {flash.rows && flash.rows.length > 0 && <ResultRows rows={flash.rows} />}
        </div>
      )}
      {error && <ErrorMessage sql={error.sql}>{error.message}</ErrorMessage>}

      <Panel title="Filters" className="max-w-xl">
        <div className="flex items-center gap-3 text-sm">
          <Label htmlFor="tbl-filter" className="font-normal whitespace-nowrap">Containing the word:</Label>
          <Input id="tbl-filter" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8" />
        </div>
      </Panel>

      {tables.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tables found in database.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="pma-table">
            <thead>
              <tr>
                <th className="w-8">
                  <Checkbox
                    checked={allChecked}
                    onCheckedChange={(v) => setSelected(v === true ? new Set(visible.map((t) => t.name)) : new Set())}
                    aria-label="Check all"
                  />
                </th>
                <th>Table</th>
                <th>Action</th>
                <th className="text-right">Rows</th>
                <th>Type</th>
                <th>Collation</th>
                <th className="text-right">Size</th>
                <th className="text-right">Overhead</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((t) => {
                const base = `/db/${enc(database)}/tables/${enc(t.name)}`;
                const isTable = t.kind === 'table';
                const marked = selected.has(t.name);
                const empty = isTable && t.rowEstimate === 0;
                return (
                  <tr key={t.name} data-marked={marked}>
                    <td>
                      <Checkbox
                        checked={marked}
                        onCheckedChange={(v) =>
                          setSelected((s) => {
                            const next = new Set(s);
                            if (v === true) next.add(t.name);
                            else next.delete(t.name);
                            return next;
                          })
                        }
                        aria-label={`Select ${t.name}`}
                      />
                    </td>
                    <th scope="row" className="!bg-transparent font-normal">
                      <Link href={base} className="pma-link font-medium" title={t.comment || undefined}>
                        {t.name}
                      </Link>
                    </th>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <ActionLink href={base} icon={Table2} label="Browse" dim={empty} />
                        <ActionLink href={`${base}/structure`} icon={Columns3} label="Structure" />
                        <ActionLink href={`${base}/search`} icon={Search} label="Search" dim={empty} />
                        {isTable && <ActionLink href={`${base}/insert`} icon={PencilRuler} label="Insert" />}
                        {isTable && (
                          <button type="button" className="inline-flex items-center gap-1 text-link hover:underline disabled:text-muted-foreground disabled:no-underline" disabled={empty} onClick={() => ask('empty', [t])}>
                            <Eraser className="h-3.5 w-3.5" aria-hidden /> Empty
                          </button>
                        )}
                        <button type="button" className="inline-flex items-center gap-1 text-destructive hover:underline" onClick={() => ask('drop', [t])}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden /> Drop
                        </button>
                      </span>
                    </td>
                    <td className="text-right tabular-nums">
                      {isTable ? (t.rowEstimate == null ? '—' : `${t.engine === 'InnoDB' ? '~' : ''}${formatInt(t.rowEstimate)}`) : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td>{isTable ? t.engine : <span className="inline-flex items-center gap-1 text-muted-foreground"><Eye className="h-3.5 w-3.5" aria-hidden /> View</span>}</td>
                    <td className="font-mono text-xs">{t.collation ?? '—'}</td>
                    <td className="text-right tabular-nums">{isTable ? formatBytes((t.dataBytes ?? 0) + (t.indexBytes ?? 0)) : '—'}</td>
                    <td className="text-right tabular-nums">{t.dataFree ? formatBytes(t.dataFree) : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td>{tables.length} table{tables.length === 1 ? '' : 's'}</td>
                <td>Sum</td>
                <td className="text-right tabular-nums">{formatInt(sum.rows)}</td>
                <td>{engines.size === 1 ? [...engines][0] : '--'}</td>
                <td className="font-mono text-xs">{collations.size === 1 ? [...collations][0] : '--'}</td>
                <td className="text-right tabular-nums">{formatBytes(sum.size)}</td>
                <td className="text-right tabular-nums">{sum.overhead ? formatBytes(sum.overhead) : '0 B'}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {tables.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted-foreground">With selected:</span>
          <select
            value=""
            disabled={selected.size === 0 || pending}
            onChange={(e) => bulk(e.target.value as Bulk)}
            aria-label="Action for selected tables"
            className="h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <option value="">With selected:</option>
            {BULK_LABELS.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
          {selected.size > 0 && <span className="text-muted-foreground">{selected.size} selected</span>}
        </div>
      )}

      <Panel title="Create new table" icon={<Plus className="h-4 w-4" aria-hidden />} className="max-w-3xl">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Math.min(100, Math.max(1, Number(newCols) || 1));
            router.push(`/db/${enc(database)}/create-table?name=${enc(newName.trim())}&columns=${n}`);
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="new-table" className="font-normal">Table name</Label>
            <Input id="new-table" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={64} className="h-8 w-64" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-cols" className="font-normal">Number of columns</Label>
            <Input id="new-cols" type="number" min={1} max={100} value={newCols} onChange={(e) => setNewCols(e.target.value)} className="h-8 w-24" />
          </div>
          <Button type="submit" size="sm" disabled={!newName.trim()}>Create</Button>
          <Link href={`/db/${enc(database)}/create-view`} className="pma-link ml-auto inline-flex items-center gap-1 self-center text-sm">
            <Eye className="h-4 w-4" aria-hidden /> Create view
          </Link>
        </form>
      </Panel>

      <ConfirmSqlDialog
        open={!!confirm}
        title={confirm?.kind === 'empty' ? 'Empty tables' : 'Drop tables'}
        description={
          confirm?.kind === 'drop' ? (
            <>You are about to <strong>DESTROY</strong> {confirm.tables.length === 1 ? 'a complete table' : `${confirm.tables.length} complete tables`}!</>
          ) : (
            <>You are about to <strong>TRUNCATE</strong> {confirm?.tables.length === 1 ? 'a complete table' : `${confirm?.tables.length} complete tables`}!</>
          )
        }
        sql={confirmSql}
        pending={pending}
        error={confirmError}
        onConfirm={run}
        onCancel={() => setConfirm(null)}
      >
        <div className="flex items-center gap-2 text-sm">
          <Checkbox id="fk" checked={!fkOff} onCheckedChange={(v) => setFkOff(v !== true)} />
          <Label htmlFor="fk" className="font-normal">Enable foreign key checks</Label>
          <HelpTip label="Foreign key checks" href="/help/structure#table-operations">
            Clear this to empty or drop tables that other tables reference through foreign keys. Checks are turned off only
            for this operation.
          </HelpTip>
        </div>
      </ConfirmSqlDialog>
    </div>
  );
}

function ActionLink({ href, icon: Icon, label, dim }: { href: string; icon: typeof Table2; label: string; dim?: boolean }) {
  return (
    <Link href={href} className={dim ? 'inline-flex items-center gap-1 text-muted-foreground hover:underline' : 'inline-flex items-center gap-1 text-link hover:underline'}>
      <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
    </Link>
  );
}
