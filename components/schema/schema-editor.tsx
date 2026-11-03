'use client';
import { useState } from 'react';
import { CheckCircle2, KeyRound, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatInt } from '@/lib/explorer/format';
import { isEditableColumn, type Dialect } from '@/lib/schema/column-form';
import type { AlterSuccess } from '@/hooks/use-alter-table';
import type { ColumnInfo, IndexInfo, TableStructure } from '@/lib/explorer/types';
import { ColumnDialog } from './column-dialog';
import { IndexDialog } from './index-dialog';
import { ConfirmAlterDialog } from './confirm-alter-dialog';

type DialogState =
  | { kind: 'addColumn' }
  | { kind: 'editColumn'; column: ColumnInfo }
  | { kind: 'dropColumn'; column: ColumnInfo }
  | { kind: 'addIndex' }
  | { kind: 'dropIndex'; index: IndexInfo }
  | { kind: 'addSurrogateKey' }
  | null;

const th = 'sticky top-0 bg-muted px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground';
const td = 'border-t px-3 py-2 align-top';

interface Props {
  database: string;
  structure: TableStructure;
  dialect: Dialect;
}

export function SchemaEditor({ database, structure, dialect }: Props) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [lastChange, setLastChange] = useState<AlterSuccess | null>(null);
  const pk = new Set(structure.primaryKey);
  const close = () => setDialog(null);
  const done = (r: AlterSuccess) => {
    setDialog(null);
    setLastChange(r);
  };
  const surrogateName = structure.columns.some((c) => c.name === 'id') ? 'row_id' : 'id';
  const common = { database, structure, onClose: close, onDone: done };

  return (
    <div className="space-y-6">
      {lastChange && (
        <div role="status" className="flex items-start gap-3 rounded-md border border-emerald-600/30 bg-emerald-500/10 p-3 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <div className="min-w-0 flex-1">
            <p>
              Applied in {formatInt(lastChange.elapsedMs)} ms
              {lastChange.warnings > 0 && ` with ${lastChange.warnings} warning(s), run SHOW WARNINGS in the SQL tab right away to see them`}.
            </p>
            <pre className="mt-1 overflow-x-auto font-mono text-xs text-muted-foreground">{lastChange.sql}</pre>
          </div>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setLastChange(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {structure.primaryKey.length === 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <KeyRound className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden />
          <span className="flex-1">
            No primary key. Paging is unstable and rows can&apos;t be edited safely. Add an auto-increment{' '}
            <code className="font-mono">{surrogateName}</code> column, or make existing columns the key.
          </span>
          <Button size="sm" onClick={() => setDialog({ kind: 'addSurrogateKey' })}>Add {surrogateName} column</Button>
          <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'addIndex' })}>Choose columns…</Button>
        </div>
      )}

      <section aria-labelledby="cols-h">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="cols-h" className="text-sm font-semibold">Columns ({structure.columns.length})</h2>
          <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'addColumn' })}>
            <Plus className="mr-1 h-4 w-4" aria-hidden /> Add column
          </Button>
        </div>
        <div className="overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr>
                {['#', 'Name', 'Type', 'Null', 'Default', 'Extra', 'Comment', ''].map((h, i) => (
                  <th key={i} scope="col" className={th}>{h || <span className="sr-only">Actions</span>}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {structure.columns.map((c) => (
                <tr key={c.name} className="group hover:bg-muted/40">
                  <td className={`${td} tabular-nums text-muted-foreground`}>{c.position}</td>
                  <th scope="row" className={`${td} text-left font-mono font-medium`}>
                    <span className="inline-flex items-center gap-1.5">
                      {pk.has(c.name) && <KeyRound className="h-3.5 w-3.5 text-amber-500" aria-label="Primary key" />}
                      {c.name}
                      {c.key === 'UNI' && <Badge variant="secondary" className="text-[10px]">UNIQUE</Badge>}
                      {c.key === 'MUL' && <Badge variant="outline" className="text-[10px]">INDEX</Badge>}
                    </span>
                  </th>
                  <td className={`${td} font-mono text-xs`}>{c.columnType}</td>
                  <td className={td}>{c.nullable ? 'Yes' : 'No'}</td>
                  <td className={`${td} font-mono text-xs`}>
                    {c.defaultValue ?? <span className="italic text-muted-foreground">{c.nullable ? 'NULL' : 'none'}</span>}
                  </td>
                  <td className={`${td} text-xs`}>
                    {c.extra}
                    {c.generationExpression && <code className="block text-muted-foreground">AS ({c.generationExpression})</code>}
                  </td>
                  <td className={`${td} text-muted-foreground`}>{c.comment}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={!isEditableColumn(c)}
                      title={isEditableColumn(c) ? undefined : 'Generated columns must be edited with SQL'}
                      onClick={() => setDialog({ kind: 'editColumn', column: c })}
                      aria-label={`Edit column ${c.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      disabled={structure.columns.length === 1}
                      onClick={() => setDialog({ kind: 'dropColumn', column: c })}
                      aria-label={`Drop column ${c.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="idx-h">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="idx-h" className="text-sm font-semibold">Indexes ({structure.indexes.length})</h2>
          <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'addIndex' })}>
            <Plus className="mr-1 h-4 w-4" aria-hidden /> Add index
          </Button>
        </div>
        {structure.indexes.length === 0 ? (
          <p className="rounded-md border p-4 text-sm text-muted-foreground">No indexes. Every query on this table scans all rows.</p>
        ) : (
          <div className="overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  {['Name', 'Type', 'Unique', 'Columns', ''].map((h, i) => (
                    <th key={i} scope="col" className={th}>{h || <span className="sr-only">Actions</span>}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {structure.indexes.map((i) => (
                  <tr key={i.name} className="hover:bg-muted/40">
                    <th scope="row" className={`${td} text-left font-mono font-medium`}>{i.name}</th>
                    <td className={td}>{i.type}</td>
                    <td className={td}>{i.unique ? 'Yes' : 'No'}</td>
                    <td className={`${td} font-mono text-xs`}>
                      {i.columns.map((c) => (c.name ?? '(expression)') + (c.subPart ? `(${c.subPart})` : '')).join(', ')}
                    </td>
                    <td className={`${td} text-right`}>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => setDialog({ kind: 'dropIndex', index: i })}
                        aria-label={`Drop index ${i.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {dialog?.kind === 'addColumn' && <ColumnDialog {...common} dialect={dialect} />}
      {dialog?.kind === 'editColumn' && <ColumnDialog {...common} dialect={dialect} column={dialog.column} />}
      {dialog?.kind === 'addIndex' && <IndexDialog {...common} />}
      {dialog?.kind === 'dropColumn' && (
        <ConfirmAlterDialog
          {...common}
          destructive
          title={<>Drop column <span className="font-mono">{dialog.column.name}</span>?</>}
          description="The column and all of its data are deleted permanently. Indexes that use it are changed or removed."
          ops={[{ op: 'dropColumn', name: dialog.column.name }]}
          applyLabel="Drop column"
        />
      )}
      {dialog?.kind === 'dropIndex' && (
        <ConfirmAlterDialog
          {...common}
          destructive
          title={<>Drop {dialog.index.name === 'PRIMARY' ? 'the primary key' : <>index <span className="font-mono">{dialog.index.name}</span></>}?</>}
          description={
            dialog.index.name === 'PRIMARY'
              ? 'Without a primary key, InnoDB uses a hidden row id and rows can no longer be edited safely.'
              : 'Queries that relied on this index may become slower. No data is deleted.'
          }
          ops={[{ op: 'dropIndex', name: dialog.index.name }]}
          applyLabel="Drop index"
        />
      )}
      {dialog?.kind === 'addSurrogateKey' && (
        <ConfirmAlterDialog
          {...common}
          title={<>Add <span className="font-mono">{surrogateName}</span> primary key</>}
          description="Adds an auto-numbered column as the first column and makes it the primary key. Existing rows are numbered 1, 2, 3…"
          ops={[
            {
              op: 'addColumn',
              column: {
                name: surrogateName, type: 'bigint unsigned', nullable: false, defaultKind: 'none', defaultValue: '',
                autoIncrement: true, onUpdate: null, collation: null, comment: '',
              },
              position: 'first',
            },
            { op: 'addIndex', kind: 'PRIMARY', name: '', columns: [{ name: surrogateName, length: null }] },
          ]}
          applyLabel="Add primary key"
        />
      )}
    </div>
  );
}
