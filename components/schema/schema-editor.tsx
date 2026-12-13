'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DropdownMenu } from 'radix-ui';
import {
  CheckCircle2, ChevronDown, CornerLeftUp, KeyRound, Link2, ListPlus, Pencil, Plus, Printer, Trash2, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Panel } from '@/components/pma/panel';
import { formatBytes, formatInt } from '@/lib/explorer/format';
import { isEditableColumn, type Dialect } from '@/lib/schema/column-form';
import { quoteId } from '@/lib/schema/ddl';
import type { AlterSuccess } from '@/hooks/use-alter-table';
import type { AlterOp, IndexKind } from '@/lib/schema/types';
import type { ColumnInfo, IndexInfo, TableStructure } from '@/lib/explorer/types';
import { ColumnDialog } from './column-dialog';
import { IndexDialog } from './index-dialog';
import { ConfirmAlterDialog } from './confirm-alter-dialog';

const enc = encodeURIComponent;

type IndexInit = { kind: IndexKind; name: string; columns: { name: string; length: number | null }[] };

type DialogState =
  | { kind: 'addColumn'; position: 'first' | 'end' | { after: string } }
  | { kind: 'editColumn'; column: ColumnInfo }
  | { kind: 'confirm'; title: React.ReactNode; description: React.ReactNode; ops: AlterOp[]; destructive?: boolean; applyLabel: string }
  | { kind: 'index'; initial?: IndexInit; replace?: string }
  | null;

/* ---------- Column classification (what each quick action may do) ---------- */
const PREFIX_NEEDED = /text|blob/i; // indexes on TEXT/BLOB need a prefix length
const FULLTEXT_OK = /^(char|varchar|tinytext|text|mediumtext|longtext)$/i;
const SPATIAL_OK = /^(geometry|point|linestring|polygon|multipoint|multilinestring|multipolygon|geometrycollection|geomcollection)$/i;

const KIND_LABEL: Record<IndexKind, string> = { PRIMARY: 'Primary', UNIQUE: 'Unique', INDEX: 'Index', SPATIAL: 'Spatial', FULLTEXT: 'Fulltext' };

/** phpMyAdmin shows the type without UNSIGNED/ZEROFILL and lists those under "Attributes". */
function splitType(c: ColumnInfo) {
  const attrs: string[] = [];
  if (/\bunsigned\b/i.test(c.columnType)) attrs.push('UNSIGNED');
  if (/\bzerofill\b/i.test(c.columnType)) attrs.push('UNSIGNED ZEROFILL'.replace('UNSIGNED ', ''));
  const onUpdate = /on update (\S+(?:\(\d*\))?)/i.exec(c.extra)?.[1];
  if (onUpdate) attrs.push(`on update ${onUpdate}`);
  const type = c.columnType.replace(/\s+(unsigned|zerofill)\b/gi, '');
  const extra = c.extra
    .replace(/on update \S+(\(\d*\))?/i, '')
    .replace(/\bDEFAULT_GENERATED\b/i, '')
    .trim();
  return { type, attrs: attrs.join(' '), extra };
}

/** phpMyAdmin-style Structure tab: column rows with Change / Drop / index actions, "With selected", indexes, information. */
export function SchemaEditor({ database, structure, dialect }: { database: string; structure: TableStructure; dialect: Dialect }) {
  const { columns, indexes, table } = structure;
  const [dialog, setDialog] = useState<DialogState>(null);
  const [lastChange, setLastChange] = useState<AlterSuccess | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [addWhere, setAddWhere] = useState('end');
  const pk = new Set(structure.primaryKey);
  const hasPk = pk.size > 0;
  const tableUrl = `/db/${enc(database)}/tables/${enc(table.name)}`;

  const close = () => setDialog(null);
  const done = (r: AlterSuccess) => {
    setDialog(null);
    setSelected(new Set());
    setLastChange(r);
  };
  const common = { database, structure, onClose: close, onDone: done };
  const byName = useMemo(() => new Map(columns.map((c) => [c.name, c])), [columns]);
  const allChecked = selected.size === columns.length && columns.length > 0;

  /** Index on one or more columns (in table order), like phpMyAdmin's Primary/Unique/Index/… links. */
  const indexOn = (kind: IndexKind, names: string[]) => {
    const cols = columns.filter((c) => names.includes(c.name));
    if (!cols.length) return;
    const list = <span className="font-mono">{cols.map((c) => c.name).join(', ')}</span>;
    // TEXT/BLOB need a prefix length (except FULLTEXT): let the user set it in the index dialog
    if (kind !== 'FULLTEXT' && cols.some((c) => PREFIX_NEEDED.test(c.dataType))) {
      setDialog({
        kind: 'index',
        initial: { kind, name: '', columns: cols.map((c) => ({ name: c.name, length: PREFIX_NEEDED.test(c.dataType) ? 100 : null })) },
        replace: kind === 'PRIMARY' && hasPk ? 'PRIMARY' : undefined,
      });
      return;
    }
    const add: AlterOp = { op: 'addIndex', kind, name: '', columns: cols.map((c) => ({ name: c.name, length: null })) };
    if (kind === 'PRIMARY' && hasPk) {
      setDialog({
        kind: 'confirm',
        title: <>Replace the primary key with {list}?</>,
        description: (
          <>
            The table already has a primary key on <span className="font-mono">{structure.primaryKey.join(', ')}</span>. It will be
            dropped and recreated. This fails if the new columns contain duplicate or NULL values.
          </>
        ),
        ops: [{ op: 'dropIndex', name: 'PRIMARY' }, add],
        destructive: true,
        applyLabel: 'Replace primary key',
      });
      return;
    }
    setDialog({
      kind: 'confirm',
      title: <>Add {KIND_LABEL[kind].toLowerCase()} {kind === 'PRIMARY' ? 'key' : 'index'} on {list}</>,
      description:
        kind === 'UNIQUE' || kind === 'PRIMARY'
          ? 'Fails if the column values are not already unique (and, for a primary key, not NULL).'
          : 'Speeds up searches, sorting and joins on these columns. No data changes.',
      ops: [add],
      applyLabel: kind === 'PRIMARY' ? 'Add primary key' : 'Add index',
    });
  };

  const dropColumns = (names: string[]) => {
    if (!names.length) return;
    if (names.length >= columns.length) return; // a table needs at least one column
    setDialog({
      kind: 'confirm',
      title: names.length === 1 ? <>Drop column <span className="font-mono">{names[0]}</span>?</> : <>Drop {names.length} columns?</>,
      description: (
        <>
          You are about to <strong>DESTROY</strong> {names.length === 1 ? 'this column' : <>the columns <span className="font-mono">{names.join(', ')}</span></>} and
          all of {names.length === 1 ? 'its' : 'their'} data. Indexes that use {names.length === 1 ? 'it' : 'them'} are changed or removed.
        </>
      ),
      ops: names.map((name) => ({ op: 'dropColumn' as const, name })),
      destructive: true,
      applyLabel: names.length === 1 ? 'Drop column' : `Drop ${names.length} columns`,
    });
  };

  const dropIndex = (i: IndexInfo) =>
    setDialog({
      kind: 'confirm',
      title: <>Drop {i.name === 'PRIMARY' ? 'the primary key' : <>index <span className="font-mono">{i.name}</span></>}?</>,
      description:
        i.name === 'PRIMARY'
          ? 'Without a primary key, InnoDB uses a hidden row id and rows can no longer be edited safely.'
          : 'Queries that relied on this index may become slower. No data is deleted.',
      ops: [{ op: 'dropIndex', name: i.name }],
      destructive: true,
      applyLabel: 'Drop index',
    });

  const editIndex = (i: IndexInfo) =>
    setDialog({
      kind: 'index',
      replace: i.name,
      initial: {
        kind: i.name === 'PRIMARY' ? 'PRIMARY' : i.type === 'FULLTEXT' ? 'FULLTEXT' : i.type === 'SPATIAL' ? 'SPATIAL' : i.unique ? 'UNIQUE' : 'INDEX',
        name: i.name === 'PRIMARY' ? '' : i.name,
        columns: i.columns.filter((c) => c.name).map((c) => ({ name: c.name!, length: c.subPart })),
      },
    });

  const surrogateName = columns.some((c) => c.name === 'id') ? 'row_id' : 'id';
  const sel = columns.filter((c) => selected.has(c.name)).map((c) => c.name);
  const selCols = sel.map((n) => byName.get(n)!);
  const distinctSql = (c: string) =>
    `SELECT COUNT(*) AS Rows, ${quoteId(c)} FROM ${quoteId(table.name)} GROUP BY ${quoteId(c)} ORDER BY ${quoteId(c)};`;

  const link = 'inline-flex items-center gap-1 text-link hover:underline disabled:pointer-events-none disabled:text-muted-foreground disabled:no-underline';

  return (
    <div className="flex flex-col gap-4">
      {lastChange && (
        <div role="status" className="space-y-2">
          <div className="pma-success">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
            <p className="flex-1">
              Table <span className="font-mono">{table.name}</span> has been altered successfully ({formatInt(lastChange.elapsedMs)} ms)
              {lastChange.warnings > 0 && ` with ${lastChange.warnings} warning(s): run SHOW WARNINGS in the SQL tab right away to see them`}.
            </p>
            <button type="button" onClick={() => setLastChange(null)} aria-label="Dismiss" className="text-muted-foreground hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <pre className="pma-sql">{lastChange.sql};</pre>
        </div>
      )}

      {!hasPk && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <KeyRound className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden />
          <span className="flex-1">
            No primary key. Paging is unstable and rows can&apos;t be edited safely. Add an auto-increment{' '}
            <code className="font-mono">{surrogateName}</code> column, or tick columns below and choose <b>Primary</b>.
          </span>
          <Button
            size="sm"
            onClick={() =>
              setDialog({
                kind: 'confirm',
                title: <>Add <span className="font-mono">{surrogateName}</span> primary key</>,
                description: 'Adds an auto-numbered column as the first column and makes it the primary key. Existing rows are numbered 1, 2, 3…',
                ops: [
                  {
                    op: 'addColumn',
                    column: {
                      name: surrogateName, type: 'bigint unsigned', nullable: false, defaultKind: 'none', defaultValue: '',
                      autoIncrement: true, onUpdate: null, collation: null, comment: '',
                    },
                    position: 'first',
                  },
                  { op: 'addIndex', kind: 'PRIMARY', name: '', columns: [{ name: surrogateName, length: null }] },
                ],
                applyLabel: 'Add primary key',
              })
            }
          >
            Add {surrogateName} column
          </Button>
        </div>
      )}

      {/* ---------------- Columns ---------------- */}
      <section aria-labelledby="cols-h" className="space-y-2">
        <h2 id="cols-h" className="text-lg font-semibold">Table structure</h2>
        <div className="overflow-x-auto rounded-md border">
          <table className="pma-table">
            <thead>
              <tr>
                <th className="w-8">
                  <Checkbox
                    checked={allChecked}
                    onCheckedChange={(v) => setSelected(v === true ? new Set(columns.map((c) => c.name)) : new Set())}
                    aria-label="Check all columns"
                  />
                </th>
                <th className="text-right">#</th>
                <th>Name</th>
                <th>Type</th>
                <th>Collation</th>
                <th>Attributes</th>
                <th>Null</th>
                <th>Default</th>
                <th>Comments</th>
                <th>Extra</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {columns.map((c) => {
                const { type, attrs, extra } = splitType(c);
                const marked = selected.has(c.name);
                const editable = isEditableColumn(c);
                return (
                  <tr key={c.name} data-marked={marked}>
                    <td>
                      <Checkbox
                        checked={marked}
                        onCheckedChange={(v) =>
                          setSelected((s) => {
                            const next = new Set(s);
                            if (v === true) next.add(c.name);
                            else next.delete(c.name);
                            return next;
                          })
                        }
                        aria-label={`Select column ${c.name}`}
                      />
                    </td>
                    <td className="text-right text-muted-foreground tabular-nums">{c.position}</td>
                    <th scope="row" className="!bg-transparent text-[13px] font-normal">
                      <span className="inline-flex items-center gap-1.5 font-mono">
                        <span className={pk.has(c.name) ? 'font-semibold underline decoration-dotted underline-offset-4' : undefined}>{c.name}</span>
                        {pk.has(c.name) && <KeyRound className="h-3.5 w-3.5 text-amber-500" aria-label="Primary key" />}
                        {!pk.has(c.name) && c.key === 'UNI' && <KeyRound className="h-3.5 w-3.5 text-muted-foreground" aria-label="Unique key" />}
                      </span>
                    </th>
                    <td className="font-mono text-xs">{type}</td>
                    <td className="font-mono text-xs">{c.collation ?? ''}</td>
                    <td className="text-xs">{attrs}</td>
                    <td>{c.nullable ? 'Yes' : 'No'}</td>
                    <td className="font-mono text-xs">
                      {c.defaultValue ?? <i className="text-muted-foreground">{c.nullable ? 'NULL' : 'None'}</i>}
                    </td>
                    <td className="max-w-56 truncate text-muted-foreground" title={c.comment || undefined}>{c.comment}</td>
                    <td className="text-xs uppercase">
                      {extra}
                      {c.generationExpression && <code className="block normal-case text-muted-foreground">AS ({c.generationExpression})</code>}
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          className={link}
                          disabled={!editable}
                          title={editable ? undefined : 'Generated columns must be changed with SQL'}
                          onClick={() => setDialog({ kind: 'editColumn', column: c })}
                          aria-label={`Change column ${c.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden /> Change
                        </button>
                        <button
                          type="button"
                          className={`${link} !text-destructive`}
                          disabled={columns.length === 1}
                          onClick={() => dropColumns([c.name])}
                          aria-label={`Drop column ${c.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden /> Drop
                        </button>
                        <MoreMenu
                          column={c}
                          hasPk={hasPk}
                          isPk={pk.has(c.name)}
                          onIndex={(k) => indexOn(k, [c.name])}
                          distinctHref={`${tableUrl}/sql?sql=${enc(distinctSql(c.name))}`}
                          relationHref={`${tableUrl}/structure/relation?column=${enc(c.name)}`}
                        />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
          <CornerLeftUp className="h-4 w-4 text-muted-foreground" aria-hidden />
          <label className="flex items-center gap-1.5">
            <Checkbox
              checked={allChecked ? true : selected.size ? 'indeterminate' : false}
              onCheckedChange={(v) => setSelected(v === true ? new Set(columns.map((c) => c.name)) : new Set())}
            />
            Check all
          </label>
          <span className="italic text-muted-foreground">With selected:</span>
          <button
            type="button"
            className={link}
            disabled={sel.length !== 1 || !isEditableColumn(selCols[0])}
            title={sel.length > 1 ? 'Change one column at a time' : undefined}
            onClick={() => setDialog({ kind: 'editColumn', column: selCols[0] })}
            aria-label="Change selected column"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden /> Change
          </button>
          <button
            type="button"
            className={`${link} !text-destructive`}
            disabled={!sel.length || sel.length >= columns.length}
            title={sel.length >= columns.length && sel.length ? "A table needs at least one column" : undefined}
            onClick={() => dropColumns(sel)}
            aria-label="Drop selected columns"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Drop
          </button>
          {(['PRIMARY', 'UNIQUE', 'INDEX', 'SPATIAL', 'FULLTEXT'] as IndexKind[]).map((k) => {
            const ok =
              sel.length > 0 &&
              (k !== 'FULLTEXT' || selCols.every((c) => FULLTEXT_OK.test(c.dataType))) &&
              (k !== 'SPATIAL' || (sel.length === 1 && SPATIAL_OK.test(selCols[0].dataType)));
            return (
              <button key={k} type="button" className={link} disabled={!ok} onClick={() => indexOn(k, sel)} aria-label={`${KIND_LABEL[k]} on selected columns`}>
                {KIND_LABEL[k]}
              </button>
            );
          })}
          {sel.length > 0 && <span className="text-muted-foreground">({sel.length} selected)</span>}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-3 text-[13px]">
          <button type="button" className={link} onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" aria-hidden /> Print
          </button>
          <Link href={`${tableUrl}/structure/relation`} className={link}>
            <Link2 className="h-3.5 w-3.5" aria-hidden /> Relation view
          </Link>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setDialog({
                kind: 'addColumn',
                position: addWhere === 'end' ? 'end' : addWhere === 'first' ? 'first' : { after: addWhere.slice(6) },
              });
            }}
          >
            <ListPlus className="h-4 w-4 text-muted-foreground" aria-hidden />
            <span>Add a column</span>
            <select
              value={addWhere}
              onChange={(e) => setAddWhere(e.target.value)}
              aria-label="Where to add the column"
              className="h-7 rounded border bg-background px-1.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="end">at End of Table</option>
              <option value="first">at Beginning of Table</option>
              {columns.map((c) => (
                <option key={c.name} value={`after:${c.name}`}>after {c.name}</option>
              ))}
            </select>
            <Button type="submit" size="sm" variant="outline" className="h-7">Go</Button>
          </form>
        </div>
      </section>

      {/* ---------------- Indexes ---------------- */}
      <Panel
        title="Indexes"
        bodyClassName="p-0"
        footer={
          <div className="flex w-full items-center justify-between gap-3 text-[13px]">
            <span className="text-muted-foreground">Cardinality is an estimate; run Analyze table (Operations) to refresh it.</span>
            <Button size="sm" variant="outline" className="h-7" onClick={() => setDialog({ kind: 'index' })}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Create an index
            </Button>
          </div>
        }
      >
        {indexes.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">No index defined! Every query on this table scans all rows.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="pma-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Keyname</th>
                  <th>Type</th>
                  <th>Unique</th>
                  <th>Packed</th>
                  <th>Column</th>
                  <th className="text-right">Cardinality</th>
                  <th>Collation</th>
                  <th>Null</th>
                  <th>Comment</th>
                </tr>
              </thead>
              <tbody>
                {indexes.map((i) =>
                  i.columns.map((c, n) => (
                    <tr key={`${i.name}:${n}`}>
                      {n === 0 && (
                        <>
                          <td rowSpan={i.columns.length} className="whitespace-nowrap">
                            <span className="inline-flex items-center gap-3 text-xs">
                              <button
                                type="button"
                                className={link}
                                disabled={i.columns.some((x) => !x.name)}
                                title={i.columns.some((x) => !x.name) ? 'Functional indexes must be changed with SQL' : undefined}
                                onClick={() => editIndex(i)}
                                aria-label={`Edit index ${i.name}`}
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                              </button>
                              <button type="button" className={`${link} !text-destructive`} onClick={() => dropIndex(i)} aria-label={`Drop index ${i.name}`}>
                                <Trash2 className="h-3.5 w-3.5" aria-hidden /> Drop
                              </button>
                            </span>
                          </td>
                          <th scope="row" rowSpan={i.columns.length} className="!bg-transparent font-mono font-normal">{i.name}</th>
                          <td rowSpan={i.columns.length}>{i.type}</td>
                          <td rowSpan={i.columns.length}>{i.unique ? 'Yes' : 'No'}</td>
                          <td rowSpan={i.columns.length}>{i.packed ?? 'No'}</td>
                        </>
                      )}
                      <td className="font-mono text-xs">
                        {c.name ?? <i className="text-muted-foreground">(expression)</i>}
                        {c.subPart ? ` (${c.subPart})` : ''}
                      </td>
                      <td className="text-right tabular-nums">{c.cardinality == null ? '—' : formatInt(c.cardinality)}</td>
                      <td>{c.order === 'DESC' ? 'D' : c.order === 'ASC' ? 'A' : ''}</td>
                      <td>{c.nullable ? 'Yes' : 'No'}</td>
                      {n === 0 && <td rowSpan={i.columns.length} className="text-muted-foreground">{i.comment}</td>}
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* ---------------- Information ---------------- */}
      <Information structure={structure} />

      {dialog?.kind === 'addColumn' && <ColumnDialog {...common} dialect={dialect} initialPosition={dialog.position} />}
      {dialog?.kind === 'editColumn' && <ColumnDialog {...common} dialect={dialect} column={dialog.column} />}
      {dialog?.kind === 'index' && <IndexDialog {...common} initial={dialog.initial} replace={dialog.replace} />}
      {dialog?.kind === 'confirm' && (
        <ConfirmAlterDialog
          {...common}
          title={dialog.title}
          description={dialog.description}
          ops={dialog.ops}
          destructive={dialog.destructive}
          applyLabel={dialog.applyLabel}
        />
      )}
    </div>
  );
}

function MoreMenu({
  column: c,
  hasPk,
  isPk,
  onIndex,
  distinctHref,
  relationHref,
}: {
  column: ColumnInfo;
  hasPk: boolean;
  isPk: boolean;
  onIndex: (k: IndexKind) => void;
  distinctHref: string;
  relationHref: string;
}) {
  const item =
    'flex cursor-default items-center justify-between gap-4 rounded px-2 py-1 text-[13px] outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-accent';
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="inline-flex items-center gap-0.5 text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`More actions for ${c.name}`}
      >
        More <ChevronDown className="h-3 w-3" aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className="z-50 min-w-48 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <DropdownMenu.Item className={item} disabled={isPk} onSelect={() => onIndex('PRIMARY')}>
            Primary {hasPk && !isPk && <span className="text-xs text-muted-foreground">replaces current</span>}
          </DropdownMenu.Item>
          <DropdownMenu.Item className={item} onSelect={() => onIndex('UNIQUE')}>Unique</DropdownMenu.Item>
          <DropdownMenu.Item className={item} onSelect={() => onIndex('INDEX')}>Index</DropdownMenu.Item>
          <DropdownMenu.Item className={item} disabled={!SPATIAL_OK.test(c.dataType)} onSelect={() => onIndex('SPATIAL')}>Spatial</DropdownMenu.Item>
          <DropdownMenu.Item className={item} disabled={!FULLTEXT_OK.test(c.dataType)} onSelect={() => onIndex('FULLTEXT')}>Fulltext</DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item asChild className={item}>
            <Link href={relationHref}>Foreign key…</Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild className={item}>
            <Link href={distinctHref}>Distinct values</Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function Information({ structure }: { structure: TableStructure }) {
  const t = structure.table;
  const data = t.dataBytes ?? 0;
  const index = t.indexBytes ?? 0;
  const overhead = t.dataFree ?? 0;
  const rows = t.rowEstimate ?? 0;
  const kv = (label: string, value: React.ReactNode) => (
    <tr>
      <th scope="row" className="!bg-transparent pr-6 font-normal text-muted-foreground">{label}</th>
      <td className="text-right tabular-nums">{value}</td>
    </tr>
  );
  return (
    <Panel title="Information" bodyClassName="flex flex-wrap gap-8">
      <table className="text-sm">
        <caption className="mb-1 text-left font-semibold">Space usage</caption>
        <tbody>
          {kv('Data', formatBytes(data))}
          {kv('Index', formatBytes(index))}
          {overhead > 0 && kv('Overhead', formatBytes(overhead))}
          {kv('Effective', formatBytes(data + index - overhead))}
          {kv('Total', formatBytes(data + index))}
        </tbody>
      </table>
      <table className="text-sm">
        <caption className="mb-1 text-left font-semibold">Row statistics</caption>
        <tbody>
          {kv('Engine', t.engine ?? '—')}
          {kv('Collation', <span className="font-mono text-xs">{t.collation ?? '—'}</span>)}
          {kv('Rows', `${t.engine === 'InnoDB' ? '~' : ''}${formatInt(rows)}`)}
          {rows > 0 && kv('Row length ø', formatBytes(Math.round(data / rows)))}
          {t.autoIncrement && kv('Next autoindex', formatInt(Number(t.autoIncrement)))}
          {t.createdAt && kv('Creation', t.createdAt)}
          {t.updatedAt && kv('Last update', t.updatedAt)}
        </tbody>
      </table>
    </Panel>
  );
}
