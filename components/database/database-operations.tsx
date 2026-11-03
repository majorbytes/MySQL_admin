'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Loader2, Plus, Trash2, Type } from 'lucide-react';
import { alterDatabaseCollationAction, dropDatabasesAction } from '@/app/actions/server';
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

const enc = encodeURIComponent;

export function DatabaseOperations({ database, collation, collations }: { database: string; collation: string; collations: CollationInfo[] }) {
  const router = useRouter();
  const refresh = useRefreshSchema();
  const [name, setName] = useState('');
  const [cols, setCols] = useState('4');
  const [coll, setColl] = useState(collation);
  const [flash, setFlash] = useState<{ message: string; sql: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDrop, setConfirmDrop] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const system = SYSTEM_SCHEMAS.has(database.toLowerCase());

  const changeCollation = () =>
    start(async () => {
      setError(null);
      const res = await alterDatabaseCollationAction({ database, collation: coll });
      if (!res.ok) return setError(res.error);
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

  return (
    <div className="flex flex-col gap-4">
      {flash && <SuccessMessage message={flash.message} sql={flash.sql} onDismiss={() => setFlash(null)} />}
      {error && <ErrorMessage>{error}</ErrorMessage>}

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
    </div>
  );
}
