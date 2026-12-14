'use client';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Check, Loader2, Lock, Pencil, Search, X } from 'lucide-react';
import { setVariableAction } from '@/app/actions/variables';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Notice, SuccessMessage } from '@/components/pma/panel';
import { HelpTip } from '@/components/help/help-tip';
import { cn } from '@/lib/utils';
import { NUMERIC, setVariableSql, variableLiteral, type VariableRow } from '@/lib/server/variables-shared';

const selectCls = 'h-8 rounded-md border bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Server › Variables, phpMyAdmin style: filter, and Edit on each variable when you may SET GLOBAL. */
export function VariablesEditor({ rows, canSet, persistAvailable, initialFilter = '' }: { rows: VariableRow[]; canSet: boolean; persistAvailable: boolean; initialFilter?: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initialFilter);
  const [editing, setEditing] = useState<string | null>(null);
  const [done, setDone] = useState<{ sql: string[]; name: string; value: string; persist: boolean } | null>(null);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/\s+/g, '_');
    return rows.filter((r) => !needle || r.name.toLowerCase().includes(needle) || r.value.toLowerCase().includes(needle));
  }, [rows, q]);

  return (
    <div className="flex flex-col gap-3">
      {done && (
        <SuccessMessage
          message={
            <>
              <span className="font-mono">{done.name}</span> is now <span className="font-mono">{done.value === '' ? "''" : done.value}</span>.{' '}
              {done.persist
                ? 'SET PERSIST also stores it in mysqld-auto.cnf, so it survives a restart.'
                : 'This lasts until the server restarts: to keep it, also set it in the server configuration file (my.cnf).'}
            </>
          }
          sql={done.sql}
          onDismiss={() => setDone(null)}
        />
      )}
      {!canSet && (
        <Notice>
          Your account can&apos;t change global variables: that needs the SUPER privilege (MariaDB) or SYSTEM_VARIABLES_ADMIN
          (MySQL 8).
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute top-2 left-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Containing the word:" aria-label="Filter Variable" className="h-8 pl-8" type="search" />
        </div>
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {shown.length} of {rows.length}
        </span>
        <HelpTip label="Editing variables" href="/help/monitoring#variables">
          Edit runs <code>SET GLOBAL</code>: the new value applies to new connections at once and lasts until the server
          restarts. To keep it, also put it in the server configuration file (or, on MySQL 8, tick Persist). Variables marked
          with a lock can only be set in the configuration file.
        </HelpTip>
      </div>
      <div className="overflow-x-auto">
        <table className="pma-table min-w-0">
          <thead>
            <tr>
              <th className="w-20">Action</th>
              <th>Variable</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.name} data-marked={editing === r.name}>
                <td className="whitespace-nowrap">
                  {r.readOnly ? (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title="Read-only: set it in the server configuration file and restart">
                      <Lock className="h-3 w-3" aria-hidden /> read-only
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-xs text-link hover:underline disabled:pointer-events-none disabled:text-muted-foreground disabled:no-underline"
                      disabled={!canSet || editing === r.name}
                      onClick={() => setEditing(r.name)}
                      aria-label={`Edit ${r.name}`}
                    >
                      <Pencil className="h-3 w-3" aria-hidden /> Edit
                    </button>
                  )}
                </td>
                <td className="font-mono text-xs" title={r.comment || undefined}>
                  {r.name}
                  {r.source === 'PERSISTED' && <span className="ml-1.5 rounded bg-muted px-1 font-sans text-[10px] text-muted-foreground">persisted</span>}
                </td>
                <td className="max-w-[48rem] font-mono text-xs break-all whitespace-pre-wrap">
                  {editing === r.name ? (
                    <EditCell
                      row={r}
                      persistAvailable={persistAvailable}
                      onCancel={() => setEditing(null)}
                      onSaved={(d) => {
                        setEditing(null);
                        setDone({ ...d, name: r.name });
                        router.refresh();
                      }}
                    />
                  ) : r.value === '' ? (
                    <span className="text-muted-foreground">(empty)</span>
                  ) : (
                    r.value
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EditCell({
  row, persistAvailable, onCancel, onSaved,
}: {
  row: VariableRow;
  persistAvailable: boolean;
  onCancel: () => void;
  onSaved: (d: { sql: string[]; value: string; persist: boolean }) => void;
}) {
  const choice = (row.type === 'ENUM' || row.type === 'BOOLEAN') && row.values?.length ? row.values : null;
  const [value, setValue] = useState(() => (choice ? choice.find((c) => c.toLowerCase() === row.value.toLowerCase()) ?? choice[0] : row.value));
  const [useDefault, setUseDefault] = useState(false);
  const [persist, setPersist] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lit = variableLiteral(row, value, useDefault);
  const sql = 'sql' in lit ? setVariableSql(row.name, lit.sql, persist) : null;
  const numeric = row.type ? NUMERIC.test(row.type) : /^-?\d+(\.\d+)?$/.test(row.value);

  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    if (!sql) return;
    setPending(true);
    setError(null);
    try {
      const r = await setVariableAction({ name: row.name, value, useDefault, persist }, false);
      if (r.ok) onSaved({ sql: r.data.sql, value: r.data.value, persist });
      else setError(r.error);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-1.5 font-sans" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="flex flex-wrap items-center gap-2">
        {choice ? (
          <select value={value} onChange={(e) => setValue(e.target.value)} disabled={useDefault} className={cn(selectCls, 'min-w-32')} aria-label={`New value for ${row.name}`} autoFocus>
            {choice.map((c) => <option key={c}>{c}</option>)}
          </select>
        ) : (
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={useDefault}
            inputMode={numeric ? 'decimal' : undefined}
            aria-label={`New value for ${row.name}`}
            className="h-8 w-80 max-w-full font-mono text-xs"
            autoFocus
          />
        )}
        <Button type="submit" size="sm" className="h-8" disabled={!sql || pending}>
          {pending ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Check className="mr-1 h-3.5 w-3.5" aria-hidden />} Save
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-8" onClick={onCancel} disabled={pending}>
          <X className="mr-1 h-3.5 w-3.5" aria-hidden /> Cancel
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5">
          <Checkbox checked={useDefault} onCheckedChange={(v) => setUseDefault(v === true)} /> Reset to the default
        </label>
        {persistAvailable && (
          <label className="flex items-center gap-1.5">
            <Checkbox checked={persist} onCheckedChange={(v) => setPersist(v === true)} /> Persist (keep after a restart)
          </label>
        )}
        {numeric && (row.min || row.max) && <span>Range {row.min ?? '…'} – {row.max ?? '…'}</span>}
        {row.type === 'SET' && row.values && <span>Comma-separated, from: {row.values.slice(0, 12).join(', ')}{row.values.length > 12 ? ', …' : ''}</span>}
      </div>
      {row.comment && <p className="text-xs text-muted-foreground">{row.comment}</p>}
      {sql ? <code className="block text-[11px] text-muted-foreground">{sql};</code> : <p className="text-xs text-destructive">{'error' in lit && lit.error}</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </form>
  );
}
