'use client';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { createTableAction } from '@/app/actions/tables';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorMessage, Panel, PageTitle } from '@/components/pma/panel';
import { CollationSelect } from '@/components/server/collation-select';
import { useRefreshSchema } from '@/hooks/use-nav-tables';
import { CreateTableSchema, createTableSql } from '@/lib/schema/create-table';
import { isStringType } from '@/lib/schema/ddl';
import type { ColumnDef } from '@/lib/schema/types';
import type { CollationInfo } from '@/lib/server/info';
import { cn } from '@/lib/utils';

const TYPE_GROUPS: [string, string[]][] = [
  ['', ['INT', 'VARCHAR', 'TEXT', 'DATE']],
  ['Numeric', ['TINYINT', 'SMALLINT', 'MEDIUMINT', 'INT', 'BIGINT', 'DECIMAL', 'FLOAT', 'DOUBLE', 'BIT', 'BOOLEAN']],
  ['Date and time', ['DATE', 'DATETIME', 'TIMESTAMP', 'TIME', 'YEAR']],
  ['String', ['CHAR', 'VARCHAR', 'TINYTEXT', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'BINARY', 'VARBINARY', 'TINYBLOB', 'BLOB', 'MEDIUMBLOB', 'LONGBLOB', 'ENUM', 'SET']],
  ['Spatial', ['GEOMETRY', 'POINT', 'LINESTRING', 'POLYGON', 'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON', 'GEOMETRYCOLLECTION']],
  ['JSON', ['JSON']],
];
const NEEDS_LENGTH = new Set(['VARCHAR', 'VARBINARY', 'CHAR', 'BINARY', 'ENUM', 'SET', 'DECIMAL']);
const DEFAULT_LENGTH: Record<string, string> = { VARCHAR: '255', VARBINARY: '255', CHAR: '36', DECIMAL: '10,2', ENUM: "'a','b'", SET: "'a','b'" };
const NUMERIC = new Set(['TINYINT', 'SMALLINT', 'MEDIUMINT', 'INT', 'BIGINT', 'DECIMAL', 'FLOAT', 'DOUBLE']);
const INDEXES = ['', 'PRIMARY', 'UNIQUE', 'INDEX', 'FULLTEXT', 'SPATIAL'] as const;

type DefaultChoice = 'none' | 'value' | 'null' | 'current_timestamp';
interface Row {
  id: number;
  name: string;
  type: string;
  length: string;
  defaultChoice: DefaultChoice;
  defaultValue: string;
  collation: string;
  attribute: '' | 'unsigned' | 'on_update';
  nullable: boolean;
  index: (typeof INDEXES)[number];
  autoIncrement: boolean;
  comment: string;
}

let nextId = 1;
const blank = (): Row => ({
  id: nextId++,
  name: '',
  type: 'INT',
  length: '',
  defaultChoice: 'none',
  defaultValue: '',
  collation: '',
  attribute: '',
  nullable: false,
  index: '',
  autoIncrement: false,
  comment: '',
});

function toColumnDef(r: Row): ColumnDef {
  const len = r.length.trim();
  let type = r.type.toLowerCase() + (len ? `(${len})` : '');
  if (r.attribute === 'unsigned') type += ' unsigned';
  return {
    name: r.name.trim(),
    type,
    nullable: r.nullable,
    defaultKind: r.defaultChoice === 'current_timestamp' ? 'expression' : r.defaultChoice,
    defaultValue: r.defaultChoice === 'current_timestamp' ? 'CURRENT_TIMESTAMP' : r.defaultValue,
    autoIncrement: r.autoIncrement,
    onUpdate: r.attribute === 'on_update' ? 'CURRENT_TIMESTAMP' : null,
    collation: r.collation && isStringType(type) ? r.collation : null,
    comment: r.comment,
  };
}

const cell = 'h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** phpMyAdmin's "Create table" grid: one row per column, table options below, SQL preview. */
export function CreateTableForm({
  database,
  initialName,
  initialColumns,
  collations,
  engines,
}: {
  database: string;
  initialName: string;
  initialColumns: number;
  collations: CollationInfo[];
  engines: string[];
}) {
  const router = useRouter();
  const refresh = useRefreshSchema();
  const [name, setName] = useState(initialName);
  const [rows, setRows] = useState<Row[]>(() => Array.from({ length: initialColumns }, blank));
  const [addCount, setAddCount] = useState('1');
  const [comment, setComment] = useState('');
  const [collation, setCollation] = useState('');
  const [engine, setEngine] = useState(engines[0] ?? '');
  const [showSql, setShowSql] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const update = (id: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const request = useMemo(() => {
    const filled = rows.filter((r) => r.name.trim());
    return {
      database,
      name: name.trim(),
      columns: filled.map(toColumnDef),
      indexes: filled.filter((r) => r.index).map((r) => ({ kind: r.index as Exclude<Row['index'], ''>, column: r.name.trim() })),
      engine: engine || null,
      collation: collation || null,
      comment,
    };
  }, [rows, name, engine, collation, comment, database]);

  const check = CreateTableSchema.safeParse(request);
  const issue = check.success ? null : check.error.issues[0];
  const problem = issue
    ? `${issue.path[0] === 'columns' && typeof issue.path[1] === 'number' ? `Column "${request.columns[issue.path[1]]?.name ?? issue.path[1] + 1}": ` : issue.path[0] === 'name' ? 'Table name: ' : ''}${issue.message}`
    : null;

  const save = () =>
    start(async () => {
      setError(null);
      const res = await createTableAction(request);
      if (!res.ok) return setError(res.error);
      refresh();
      router.push(`/db/${encodeURIComponent(database)}/tables/${encodeURIComponent(request.name)}/structure?created=1`);
    });

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Create table</PageTitle>
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1">
          <Label htmlFor="ct-name" className="font-normal">Table name</Label>
          <Input id="ct-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={64} className="h-8 w-72" autoFocus={!initialName} />
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Math.min(100, Math.max(1, Number(addCount) || 1));
            setRows((rs) => [...rs, ...Array.from({ length: n }, blank)]);
          }}
        >
          <span className="pb-1.5 text-sm">Add</span>
          <Input type="number" min={1} max={100} value={addCount} onChange={(e) => setAddCount(e.target.value)} aria-label="Number of columns to add" className="h-8 w-20" />
          <span className="pb-1.5 text-sm">column(s)</span>
          <Button type="submit" variant="outline" size="sm">
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Go
          </Button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <table className="pma-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Length/Values</th>
              <th>Default</th>
              <th>Collation</th>
              <th>Attributes</th>
              <th>Null</th>
              <th>Index</th>
              <th title="AUTO_INCREMENT">A_I</th>
              <th>Comments</th>
              <th><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const stringy = isStringType(r.type.toLowerCase() + (r.length ? `(${r.length})` : ''));
              return (
                <tr key={r.id}>
                  <td>
                    <Input value={r.name} onChange={(e) => update(r.id, { name: e.target.value })} aria-label={`Column ${i + 1} name`} maxLength={64} className="h-8 w-40 font-mono" />
                  </td>
                  <td>
                    <select
                      value={r.type}
                      onChange={(e) => {
                        const t = e.target.value;
                        update(r.id, {
                          type: t,
                          length: NEEDS_LENGTH.has(t) ? (r.length || DEFAULT_LENGTH[t] || '') : r.length && !NEEDS_LENGTH.has(r.type) ? r.length : '',
                          attribute: r.attribute === 'unsigned' && !NUMERIC.has(t) ? '' : r.attribute,
                        });
                      }}
                      aria-label={`Column ${i + 1} type`}
                      className={cn(cell, 'w-32')}
                    >
                      {TYPE_GROUPS.map(([g, types]) =>
                        g ? (
                          <optgroup key={g} label={g}>
                            {types.map((t) => <option key={g + t} value={t}>{t}</option>)}
                          </optgroup>
                        ) : (
                          types.map((t) => <option key={'q' + t} value={t}>{t}</option>)
                        ),
                      )}
                    </select>
                  </td>
                  <td>
                    <Input value={r.length} onChange={(e) => update(r.id, { length: e.target.value })} aria-label={`Column ${i + 1} length or values`} className="h-8 w-28 font-mono" />
                  </td>
                  <td>
                    <div className="flex flex-col gap-1">
                      <select
                        value={r.defaultChoice}
                        onChange={(e) => update(r.id, { defaultChoice: e.target.value as DefaultChoice, nullable: e.target.value === 'null' ? true : r.nullable })}
                        aria-label={`Column ${i + 1} default`}
                        className={cn(cell, 'w-40')}
                      >
                        <option value="none">None</option>
                        <option value="value">As defined:</option>
                        <option value="null">NULL</option>
                        <option value="current_timestamp">CURRENT_TIMESTAMP</option>
                      </select>
                      {r.defaultChoice === 'value' && (
                        <Input value={r.defaultValue} onChange={(e) => update(r.id, { defaultValue: e.target.value })} aria-label={`Column ${i + 1} default value`} className="h-8 w-40 font-mono" />
                      )}
                    </div>
                  </td>
                  <td>
                    <CollationSelect
                      collations={collations}
                      value={r.collation}
                      onChange={(v) => update(r.id, { collation: v })}
                      allowEmpty=""
                      aria-label={`Column ${i + 1} collation`}
                      className={cn('w-40', !stringy && 'opacity-50')}
                    />
                  </td>
                  <td>
                    <select value={r.attribute} onChange={(e) => update(r.id, { attribute: e.target.value as Row['attribute'] })} aria-label={`Column ${i + 1} attributes`} className={cn(cell, 'w-44')}>
                      <option value="" />
                      <option value="unsigned" disabled={!NUMERIC.has(r.type)}>UNSIGNED</option>
                      <option value="on_update">on update CURRENT_TIMESTAMP</option>
                    </select>
                  </td>
                  <td className="text-center">
                    <Checkbox checked={r.nullable} onCheckedChange={(v) => update(r.id, { nullable: v === true })} aria-label={`Column ${i + 1} nullable`} />
                  </td>
                  <td>
                    <select value={r.index} onChange={(e) => update(r.id, { index: e.target.value as Row['index'] })} aria-label={`Column ${i + 1} index`} className={cn(cell, 'w-28')}>
                      {INDEXES.map((x) => <option key={x} value={x}>{x || '---'}</option>)}
                    </select>
                  </td>
                  <td className="text-center">
                    <Checkbox
                      checked={r.autoIncrement}
                      onCheckedChange={(v) => update(r.id, { autoIncrement: v === true, index: v === true && !r.index ? 'PRIMARY' : r.index })}
                      aria-label={`Column ${i + 1} auto increment`}
                    />
                  </td>
                  <td>
                    <Input value={r.comment} onChange={(e) => update(r.id, { comment: e.target.value })} aria-label={`Column ${i + 1} comment`} className="h-8 w-40" />
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.id !== r.id) : rs))}
                      disabled={rows.length === 1}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive disabled:opacity-30"
                      aria-label={`Remove column ${i + 1}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Panel title="Table options" className="max-w-4xl">
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="ct-comment" className="font-normal">Table comments</Label>
            <Input id="ct-comment" value={comment} onChange={(e) => setComment(e.target.value)} className="h-8" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-coll" className="font-normal">Collation</Label>
            <CollationSelect id="ct-coll" collations={collations} value={collation} onChange={setCollation} allowEmpty="(database default)" className="w-full" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-engine" className="font-normal">Storage Engine</Label>
            <select id="ct-engine" value={engine} onChange={(e) => setEngine(e.target.value)} className={cn(cell, 'w-full')}>
              {engines.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
        </div>
      </Panel>

      {showSql && <pre className="pma-sql max-w-4xl">{check.success ? createTableSql(check.data) + ';' : `-- ${problem}`}</pre>}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {!error && problem && request.columns.length > 0 && name.trim() && <p className="text-sm text-amber-600 dark:text-amber-400">{problem}</p>}

      <div className="flex items-center justify-end gap-2 border-t pt-3">
        <Button variant="outline" size="sm" onClick={() => setShowSql((v) => !v)}>
          {showSql ? 'Hide SQL' : 'Preview SQL'}
        </Button>
        <Button size="sm" onClick={save} disabled={pending || !check.success}>
          {pending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />} Save
        </Button>
      </div>
    </div>
  );
}
