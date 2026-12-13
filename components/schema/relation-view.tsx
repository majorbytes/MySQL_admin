'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ArrowLeft, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { saveForeignKeyAction } from '@/app/actions/relations';
import { Button } from '@/components/ui/button';
import { Notice, Panel, SuccessMessage } from '@/components/pma/panel';
import { useSqlAction } from '@/components/pma/use-sql-action';
import { HelpTip } from '@/components/help/help-tip';
import type { ForeignKey, IncomingForeignKey, RelationColumn } from '@/lib/schema/foreign-keys';
import { ForeignKeyDialog } from './foreign-key-dialog';

const enc = encodeURIComponent;
const link = 'inline-flex items-center gap-1 text-link hover:underline';

interface Props {
  database: string;
  table: string;
  engine: string | null;
  columns: RelationColumn[];
  outgoing: ForeignKey[];
  incoming: IncomingForeignKey[];
  databases: string[];
  initialColumn?: string;
}

/** phpMyAdmin's Relation view: the table's foreign key constraints, plus what references it. */
export function RelationView({ database, table, engine, columns, outgoing, incoming, databases, initialColumn }: Props) {
  const router = useRouter();
  const [dialog, setDialog] = useState<{ editing?: ForeignKey; column?: string } | null>(initialColumn ? { column: initialColumn } : null);
  const [saved, setSaved] = useState<{ sql: string[]; elapsedMs: number; message: string } | null>(null);
  const act = useSqlAction();
  const innodb = (engine ?? '').toLowerCase() === 'innodb';
  const tableHref = (db: string, t: string) => `/db/${enc(db)}/tables/${enc(t)}`;
  const refText = (fk: ForeignKey) => (
    <>
      <Link href={tableHref(fk.refDatabase, fk.refTable)} className="text-link hover:underline">
        {fk.refDatabase === database ? '' : `${fk.refDatabase}.`}
        {fk.refTable}
      </Link>{' '}
      ({fk.refColumns.join(', ')})
    </>
  );

  const drop = (fk: ForeignKey) =>
    act.prepare({
      title: `Drop foreign key ${fk.name}?`,
      description: 'The rows stay as they are, but the server no longer checks that their values exist in the referenced table. The index on the column(s) is kept.',
      confirmLabel: 'Drop',
      destructive: true,
      run: (dryRun) => saveForeignKeyAction({ database, table, drop: fk.name }, dryRun),
      success: <>Foreign key <span className="font-mono">{fk.name}</span> has been dropped.</>,
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-normal">
          Relation view <span className="text-muted-foreground">of</span> <span className="font-mono">{table}</span>
        </h1>
        <Link href={`${tableHref(database, table)}/structure`} className="pma-link ml-auto inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to Structure
        </Link>
      </div>

      {saved && <SuccessMessage message={saved.message} sql={saved.sql} onDismiss={() => setSaved(null)} />}
      {act.banner}
      {!innodb && (
        <Notice>
          This table uses the <b>{engine ?? 'unknown'}</b> engine. Only InnoDB enforces foreign keys: convert the table
          under Operations › Table options first.
        </Notice>
      )}

      <Panel
        title={
          <span className="inline-flex items-center gap-1.5">
            Foreign key constraints
            <HelpTip label="Foreign keys" href="/help/structure#relation-view">
              A foreign key makes the server check that a value here exists in another table, for example that every
              order&apos;s <code>customer_id</code> is a real customer. ON DELETE / ON UPDATE say what happens when that
              row is deleted or its key changes.
            </HelpTip>
          </span>
        }
        icon={<Link2 className="h-4 w-4" aria-hidden />}
        bodyClassName="p-0"
        footer={
          <div className="flex w-full justify-end">
            <Button size="sm" variant="outline" className="h-7" onClick={() => setDialog({})} disabled={!innodb}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Add constraint
            </Button>
          </div>
        }
      >
        {outgoing.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">This table has no foreign keys.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="pma-table">
              <thead>
                <tr>
                  <th>Actions</th>
                  <th>Constraint</th>
                  <th>Column</th>
                  <th>References</th>
                  <th>ON DELETE</th>
                  <th>ON UPDATE</th>
                </tr>
              </thead>
              <tbody>
                {outgoing.map((fk) => (
                  <tr key={fk.name}>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <button type="button" className={link} onClick={() => setDialog({ editing: fk })} aria-label={`Edit foreign key ${fk.name}`}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                        </button>
                        <button type="button" className={`${link} !text-destructive`} onClick={() => drop(fk)} aria-label={`Drop foreign key ${fk.name}`}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden /> Drop
                        </button>
                      </span>
                    </td>
                    <th scope="row" className="!bg-transparent font-mono text-xs font-normal">{fk.name}</th>
                    <td className="font-mono text-xs">{fk.columns.join(', ')}</td>
                    <td className="font-mono text-xs">{refText(fk)}</td>
                    <td className="text-xs">{fk.onDelete}</td>
                    <td className="text-xs">{fk.onUpdate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Referenced by" icon={<Link2 className="h-4 w-4 rotate-180" aria-hidden />} bodyClassName="p-0">
        {incoming.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">No other table has a foreign key to {table}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="pma-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Constraint</th>
                  <th>Column</th>
                  <th>References column</th>
                  <th>ON DELETE</th>
                  <th>ON UPDATE</th>
                </tr>
              </thead>
              <tbody>
                {incoming.map((fk) => (
                  <tr key={`${fk.database}.${fk.table}.${fk.name}`}>
                    <td className="font-mono text-xs">
                      <Link href={`${tableHref(fk.database, fk.table)}/structure/relation`} className="text-link hover:underline">
                        {fk.database === database ? '' : `${fk.database}.`}
                        {fk.table}
                      </Link>
                    </td>
                    <td className="font-mono text-xs">{fk.name}</td>
                    <td className="font-mono text-xs">{fk.columns.join(', ')}</td>
                    <td className="font-mono text-xs">{fk.refColumns.join(', ')}</td>
                    <td className="text-xs">{fk.onDelete}</td>
                    <td className="text-xs">{fk.onUpdate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {incoming.some((fk) => fk.onDelete === 'CASCADE') && (
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            Deleting rows here also deletes the matching rows in the tables marked ON DELETE CASCADE.
          </p>
        )}
      </Panel>

      {dialog && (
        <ForeignKeyDialog
          database={database}
          table={table}
          ownColumns={columns}
          databases={databases}
          editing={dialog.editing}
          initialColumn={dialog.column}
          onClose={() => setDialog(null)}
          onDone={(r) => {
            setSaved({ ...r, message: `Table ${table} has been altered successfully (${r.elapsedMs} ms).` });
            setDialog(null);
            router.refresh();
          }}
        />
      )}
      {act.dialog}
    </div>
  );
}
