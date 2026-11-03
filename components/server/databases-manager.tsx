'use client';
import Link from 'next/link';
import { useMemo, useState, useTransition, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Database, DatabaseZap, Loader2, Trash2 } from 'lucide-react';
import { createDatabaseAction, dropDatabasesAction } from '@/app/actions/server';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { ConfirmSqlDialog } from '@/components/pma/confirm-sql-dialog';
import { ErrorMessage, Panel, SuccessMessage } from '@/components/pma/panel';
import { CollationSelect } from './collation-select';
import { useRefreshSchema } from '@/hooks/use-nav-tables';
import { formatBytes, formatInt } from '@/lib/explorer/format';
import { quoteId } from '@/lib/schema/ddl';
import { SYSTEM_SCHEMAS } from '@/lib/db/types';
import type { CollationInfo, DatabaseStats } from '@/lib/server/info';

type SortKey = 'name' | 'collation' | 'tables' | 'rows' | 'size';

export function DatabasesManager({
  databases,
  collations,
  defaultCollation,
}: {
  databases: DatabaseStats[];
  collations: CollationInfo[];
  defaultCollation: string;
}) {
  const refresh = useRefreshSchema();
  const [name, setName] = useState('');
  const [collation, setCollation] = useState(defaultCollation);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'name', desc: false });
  const [flash, setFlash] = useState<{ message: string; sql: string | string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDrop, setConfirmDrop] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [creating, startCreate] = useTransition();
  const [dropping, startDrop] = useTransition();

  const rows = useMemo(() => {
    const val = (d: DatabaseStats) =>
      sort.key === 'size' ? d.dataBytes + d.indexBytes : sort.key === 'name' || sort.key === 'collation' ? d[sort.key].toLowerCase() : d[sort.key];
    return [...databases].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return sort.desc ? -c : c;
    });
  }, [databases, sort]);

  const droppable = rows.filter((d) => !SYSTEM_SCHEMAS.has(d.name.toLowerCase()));
  const allChecked = droppable.length > 0 && droppable.every((d) => selected.has(d.name));
  const totals = databases.reduce(
    (t, d) => ({ tables: t.tables + d.tables, rows: t.rows + d.rows, size: t.size + d.dataBytes + d.indexBytes }),
    { tables: 0, rows: 0, size: 0 },
  );

  const create = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    startCreate(async () => {
      const res = await createDatabaseAction({ name: name.trim(), collation: collation || null });
      if (!res.ok) return setError(res.error);
      setFlash({ message: `Database ${name} has been created.`, sql: res.data.sql });
      setName('');
      refresh();
    });
  };

  const drop = () =>
    startDrop(async () => {
      setDropError(null);
      const names = [...selected];
      const res = await dropDatabasesAction({ names });
      if (!res.ok) return setDropError(res.error);
      setConfirmDrop(false);
      setSelected(new Set());
      setFlash({ message: `${names.length} database${names.length === 1 ? ' has' : 's have'} been dropped successfully.`, sql: res.data.sql });
      refresh();
    });

  const header = (key: SortKey, label: string, right = false) => {
    const on = sort.key === key;
    const Icon = sort.desc ? ArrowDown : ArrowUp;
    return (
      <th scope="col" aria-sort={on ? (sort.desc ? 'descending' : 'ascending') : 'none'} className={right ? 'text-right' : undefined}>
        <button
          type="button"
          onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }))}
          className="inline-flex items-center gap-1 text-link hover:underline"
        >
          {label}
          {on && <Icon className="h-3 w-3" aria-hidden />}
        </button>
      </th>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {flash && <SuccessMessage message={flash.message} sql={flash.sql} onDismiss={() => setFlash(null)} />}

      <Panel id="create" title="Create database" icon={<DatabaseZap className="h-4 w-4" aria-hidden />} className="max-w-3xl">
        <form onSubmit={create} className="flex flex-wrap items-center gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Database name"
            aria-label="Database name"
            maxLength={64}
            className="h-8 w-64"
          />
          <CollationSelect collations={collations} value={collation} onChange={setCollation} allowEmpty="Collation" aria-label="Collation" className="w-60" />
          <Button type="submit" size="sm" disabled={creating || !name.trim()}>
            {creating && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
            Create
          </Button>
        </form>
        {error && <div className="mt-3"><ErrorMessage>{error}</ErrorMessage></div>}
      </Panel>

      <div className="overflow-x-auto">
        <table className="pma-table min-w-0">
          <thead>
            <tr>
              <th className="w-8">
                <Checkbox
                  checked={allChecked}
                  onCheckedChange={(v) => setSelected(v === true ? new Set(droppable.map((d) => d.name)) : new Set())}
                  aria-label="Check all"
                />
              </th>
              {header('name', 'Database')}
              {header('collation', 'Collation')}
              {header('tables', 'Tables', true)}
              {header('rows', 'Rows', true)}
              {header('size', 'Size', true)}
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const system = SYSTEM_SCHEMAS.has(d.name.toLowerCase());
              const marked = selected.has(d.name);
              return (
                <tr key={d.name} data-marked={marked}>
                  <td>
                    <Checkbox
                      checked={marked}
                      disabled={system}
                      onCheckedChange={(v) =>
                        setSelected((s) => {
                          const next = new Set(s);
                          if (v === true) next.add(d.name);
                          else next.delete(d.name);
                          return next;
                        })
                      }
                      aria-label={`Select ${d.name}`}
                    />
                  </td>
                  <td>
                    <Link href={`/db/${encodeURIComponent(d.name)}`} className="pma-link inline-flex items-center gap-1.5">
                      <Database className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                      {d.name}
                    </Link>
                  </td>
                  <td className="font-mono text-xs">{d.collation}</td>
                  <td className="text-right tabular-nums">{formatInt(d.tables)}</td>
                  <td className="text-right tabular-nums">{formatInt(d.rows)}</td>
                  <td className="text-right tabular-nums">{formatBytes(d.dataBytes + d.indexBytes)}</td>
                  <td className="whitespace-nowrap">
                    <Link href={`/db/${encodeURIComponent(d.name)}/sql`} className="pma-link text-xs">SQL</Link>
                    <span className="mx-1.5 text-muted-foreground">·</span>
                    <Link href={`/db/${encodeURIComponent(d.name)}/export`} className="pma-link text-xs">Export</Link>
                    <span className="mx-1.5 text-muted-foreground">·</span>
                    <Link href={`/db/${encodeURIComponent(d.name)}/operations`} className="pma-link text-xs">Operations</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td>Total: {databases.length}</td>
              <td />
              <td className="text-right tabular-nums">{formatInt(totals.tables)}</td>
              <td className="text-right tabular-nums">{formatInt(totals.rows)}</td>
              <td className="text-right tabular-nums">{formatBytes(totals.size)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex items-center gap-3 text-sm">
        <span className="text-muted-foreground">With selected:</span>
        <Button
          variant="outline"
          size="sm"
          disabled={selected.size === 0}
          onClick={() => {
            setDropError(null);
            setConfirmDrop(true);
          }}
        >
          <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden /> Drop
        </Button>
        <span className="text-xs text-muted-foreground">Sizes and row counts are estimates from information_schema.</span>
      </div>

      <ConfirmSqlDialog
        open={confirmDrop}
        title="Drop databases"
        description={<>You are about to <strong>DESTROY</strong> {selected.size === 1 ? 'a complete database' : `${selected.size} complete databases`}!</>}
        sql={[...selected].map((n) => `DROP DATABASE ${quoteId(n)}`)}
        pending={dropping}
        error={dropError}
        onConfirm={drop}
        onCancel={() => setConfirmDrop(false)}
      />
    </div>
  );
}
