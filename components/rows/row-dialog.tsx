'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, KeyRound, Loader2 } from 'lucide-react';
import { loadRowAction, insertRowAction, updateRowAction } from '@/app/actions/rows';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { rowsKey } from '@/hooks/use-table-rows';
import { cn } from '@/lib/utils';
import type { ColumnInfo, TableStructure } from '@/lib/explorer/types';
import { editorKind, hasDefault, isAutoIncrement, parseEnumValues } from '@/lib/rows/column-kinds';
import { buildInsert, buildUpdate, inlineParams } from '@/lib/rows/dml';
import type { RowKey } from '@/lib/rows/client';
import type { LoadedValue, WireValue } from '@/lib/rows/types';

type Mode = 'value' | 'null' | 'default';
interface Field {
  mode: Mode;
  text: string; // hex for binary columns (without 0x)
}

interface Props {
  database: string;
  structure: TableStructure;
  /** undefined = insert a new row */
  rowKey?: RowKey;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** Edit dialog opened via "Copy": start in "save as new row" mode */
  initialAsNew?: boolean;
  /** Render as a page section (Insert tab) instead of a modal */
  inline?: boolean;
}

const fromLoaded = (v: LoadedValue): Field =>
  v.kind === 'null' ? { mode: 'null', text: '' } : v.kind === 'text' ? { mode: 'value', text: v.text } : v.kind === 'hex' ? { mode: 'value', text: v.hex } : { mode: 'value', text: '' };

const toWire = (c: ColumnInfo, f: Field): WireValue =>
  f.mode === 'null' ? { kind: 'null' } : f.mode === 'default' ? { kind: 'default' } : editorKind(c) === 'binary' ? { kind: 'hex', hex: f.text.replace(/^0x/i, '').toLowerCase() } : { kind: 'text', text: f.text };

function fieldError(c: ColumnInfo, f: Field): string | null {
  if (f.mode !== 'value') return null;
  const kind = editorKind(c);
  if (kind === 'json') {
    try {
      JSON.parse(f.text);
    } catch {
      return 'Not valid JSON';
    }
  }
  if (kind === 'binary' && !/^(0x)?(?:[0-9a-f]{2})*$/i.test(f.text.trim())) return 'Hex bytes, e.g. 0x00ff10';
  return null;
}

export function RowDialog({ database, structure, rowKey, onClose, onSaved, initialAsNew = false, inline = false }: Props) {
  const isEdit = !!rowKey;
  const [asNew, setAsNew] = useState(!isEdit || initialAsNew); // edit dialog can "save as new row"
  const [loaded, setLoaded] = useState<Record<string, LoadedValue> | null>(null);
  const [fields, setFields] = useState<Record<string, Field>>(() =>
    isEdit
      ? {}
      : Object.fromEntries(structure.columns.map((c) => [c.name, { mode: hasDefault(c) ? 'default' : 'value', text: '' } as Field])),
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const queryClient = useQueryClient();
  const t = structure.table.name;
  const pk = new Set(structure.primaryKey);
  const editable = structure.columns.filter((c) => editorKind(c) !== 'generated');

  useEffect(() => {
    if (!rowKey) return;
    let live = true;
    void loadRowAction({ database, table: t, key: rowKey }).then((res) => {
      if (!live) return;
      if (!res.ok) return setLoadError(res.error);
      setLoaded(res.data);
      setFields(Object.fromEntries(Object.entries(res.data).map(([k, v]) => [k, fromLoaded(v)])));
    });
    return () => {
      live = false;
    };
  }, [database, t, rowKey]);

  const set = (name: string, patch: Partial<Field>) => setFields((f) => ({ ...f, [name]: { ...f[name], ...patch } }));

  // One place turns the form into a payload; the preview and Save both use it
  type Payload = { kind: 'insert'; values: Record<string, WireValue> } | { kind: 'update'; set: Record<string, WireValue>; original: Record<string, WireValue> };
  const { payload, statement, invalid } = useMemo(() => {
    const invalid = editable.some((c) => fields[c.name] && fieldError(c, fields[c.name]));
    if (!isEdit || asNew) {
      const values: Record<string, WireValue> = {};
      for (const c of editable) {
        const f = fields[c.name];
        if (!f || loaded?.[c.name]?.kind === 'tooLarge') continue;
        // Duplicating: let AUTO_INCREMENT assign a fresh id
        values[c.name] = isEdit && isAutoIncrement(c) ? { kind: 'default' } : toWire(c, f);
      }
      const payload: Payload = { kind: 'insert', values };
      return { payload, statement: buildInsert(t, values), invalid };
    }
    if (!loaded) return { payload: null, statement: null, invalid: true };
    const set: Record<string, WireValue> = {};
    const original: Record<string, WireValue> = {};
    for (const c of editable) {
      const o = loaded[c.name];
      const f = fields[c.name];
      if (!o || !f || o.kind === 'tooLarge') continue;
      const before = fromLoaded(o);
      if (before.mode !== f.mode || (f.mode === 'value' && before.text !== f.text)) {
        set[c.name] = toWire(c, f);
        original[c.name] = o;
      }
    }
    if (!Object.keys(set).length) return { payload: null, statement: null, invalid };
    const payload: Payload = { kind: 'update', set, original };
    return { payload, statement: buildUpdate(t, rowKey!, set, original), invalid };
  }, [fields, loaded, asNew, isEdit, editable, t, rowKey]);

  const save = () => {
    if (!payload || invalid) return;
    setError(null);
    startTransition(async () => {
      if (payload.kind === 'insert') {
        const res = await insertRowAction({ database, table: t, values: payload.values });
        if (!res.ok) return setError(res.error);
        await queryClient.invalidateQueries({ queryKey: rowsKey(database, t) });
        onSaved(`Inserted 1 row${res.data.insertId !== '0' ? ` (id ${res.data.insertId})` : ''}.`);
      } else {
        const res = await updateRowAction({ database, table: t, key: rowKey!, set: payload.set, original: payload.original });
        if (!res.ok) return setError(res.error);
        await queryClient.invalidateQueries({ queryKey: rowsKey(database, t) });
        const n = Object.keys(payload.set).length;
        onSaved(`Saved ${n} change${n === 1 ? '' : 's'}.`);
      }
    });
  };

  const title = !isEdit ? 'Insert row' : asNew ? 'Duplicate row' : 'Edit row';
  const keyLabel = rowKey
    ? Object.entries(rowKey).map(([k, v]) => `${k} = ${v.kind === 'text' ? v.text : v.kind === 'hex' ? `0x${v.hex}` : v.kind}`).join(', ')
    : null;

  const W = inline ? INLINE : MODAL;
  return (
    <W.Root open onOpenChange={(o: boolean) => !o && !pending && onClose()}>
      <W.Content className={inline ? 'flex max-w-4xl flex-col gap-4' : 'max-h-[90dvh] overflow-y-auto sm:max-w-3xl'}>
        <W.Header>
          <W.Title>{title}</W.Title>
          <W.Description>
            <span className="font-mono">{t}</span>
            {keyLabel && !asNew && <> · <span className="font-mono">{keyLabel}</span></>}
          </W.Description>
        </W.Header>

        {loadError ? (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        ) : isEdit && !loaded ? (
          <div className="space-y-3" aria-busy>
            {structure.columns.slice(0, 6).map((c) => <Skeleton key={c.name} className="h-9 w-full" />)}
          </div>
        ) : (
          <div className="divide-y rounded-md border">
            {structure.columns.map((c) => (
              <FieldRow
                key={c.name}
                column={c}
                isKey={pk.has(c.name)}
                field={fields[c.name]}
                loaded={loaded?.[c.name]}
                inserting={!isEdit || asNew}
                disabled={pending}
                onChange={(patch) => set(c.name, patch)}
              />
            ))}
          </div>
        )}

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">SQL that will run</p>
          <pre className="max-h-32 overflow-auto rounded-md border bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap">
            {statement ? inlineParams(statement) : isEdit && loaded ? '-- no changes yet' : '…'}
          </pre>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <W.Footer className="gap-2 sm:justify-between">
          <div>
            {isEdit && loaded && (
              <Button variant="ghost" onClick={() => setAsNew((v) => !v)} disabled={pending}>
                {asNew ? 'Back to editing this row' : 'Duplicate as new row'}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button onClick={save} disabled={pending || !payload || invalid}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              {!isEdit || asNew ? 'Insert row' : 'Save changes'}
            </Button>
          </div>
        </W.Footer>
      </W.Content>
    </W.Root>
  );
}

const MODAL = { Root: Dialog, Content: DialogContent, Header: DialogHeader, Title: DialogTitle, Description: DialogDescription, Footer: DialogFooter };
const INLINE = {
  Root: ({ children }: { children: React.ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void }) => <>{children}</>,
  Content: ({ children, className }: { children: React.ReactNode; className?: string }) => <section className={className}>{children}</section>,
  Header: ({ children }: { children: React.ReactNode }) => <div className="space-y-1">{children}</div>,
  Title: ({ children }: { children: React.ReactNode }) => <h2 className="text-lg font-semibold">{children}</h2>,
  Description: ({ children }: { children: React.ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>,
  Footer: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={cn('flex flex-col-reverse border-t pt-3 sm:flex-row sm:justify-end', className)}>{children}</div>
  ),
};

function FieldRow({ column: c, isKey, field, loaded, inserting, disabled, onChange }: {
  column: ColumnInfo;
  isKey: boolean;
  field?: Field;
  loaded?: LoadedValue;
  inserting: boolean;
  disabled: boolean;
  onChange: (patch: Partial<Field>) => void;
}) {
  const kind = editorKind(c);
  const id = `f-${c.name}`;
  const f = field ?? { mode: 'value', text: '' };
  const err = field ? fieldError(c, f) : null;
  const canDefault = inserting && hasDefault(c);
  const off = f.mode !== 'value';
  const type = (n: string) => onChange({ text: n, mode: 'value' });

  let control: React.ReactNode;
  if (kind === 'generated') {
    control = <p className="py-2 text-xs text-muted-foreground">Generated column (computed by the server)</p>;
  } else if (loaded?.kind === 'tooLarge') {
    control = <p className="py-2 text-xs text-muted-foreground">{loaded.length.toLocaleString()} bytes: too large to edit here (left unchanged)</p>;
  } else if (kind === 'enum') {
    const options = parseEnumValues(c.columnType);
    control = (
      <Select value={off ? '' : f.text} onValueChange={type} disabled={disabled}>
        <SelectTrigger id={id} className={cn('w-full', off && 'text-muted-foreground')}>
          <SelectValue placeholder={f.mode === 'null' ? 'NULL' : f.mode === 'default' ? 'DEFAULT' : 'Choose…'} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => <SelectItem key={o} value={o}>{o === '' ? "'' (empty)" : o}</SelectItem>)}
        </SelectContent>
      </Select>
    );
  } else if (kind === 'longtext' || kind === 'json') {
    control = (
      <Textarea
        id={id}
        value={off ? '' : f.text}
        placeholder={f.mode === 'null' ? 'NULL' : f.mode === 'default' ? 'DEFAULT' : ''}
        onChange={(e) => type(e.target.value)}
        disabled={disabled}
        aria-invalid={!!err}
        className="max-h-60 font-mono text-xs"
      />
    );
  } else {
    control = (
      <Input
        id={id}
        value={off ? '' : kind === 'binary' && f.text ? `0x${f.text.replace(/^0x/i, '')}` : f.text}
        placeholder={f.mode === 'null' ? 'NULL' : f.mode === 'default' ? (isAutoIncrement(c) ? 'auto' : 'DEFAULT') : kind === 'binary' ? '0x…' : ''}
        onChange={(e) => type(kind === 'binary' ? e.target.value.replace(/^0x/i, '') : e.target.value)}
        disabled={disabled}
        aria-invalid={!!err}
        className="font-mono text-sm"
      />
    );
  }

  return (
    <div className="grid grid-cols-[minmax(8rem,12rem)_1fr_auto] items-start gap-3 px-3 py-2">
      <label htmlFor={id} className="min-w-0 pt-1.5">
        <span className="flex items-center gap-1 truncate font-mono text-sm">
          {isKey && <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Primary key" />}
          {c.name}
        </span>
        <span className="block truncate text-[11px] text-muted-foreground">{c.columnType}</span>
      </label>
      <div className="min-w-0">
        {control}
        {err && <p className="mt-1 text-xs text-destructive">{err}</p>}
      </div>
      <div className="flex flex-col gap-1.5 pt-1.5 text-xs">
        {c.nullable && kind !== 'generated' && loaded?.kind !== 'tooLarge' && (
          <label className="flex items-center gap-1.5">
            <Checkbox checked={f.mode === 'null'} onCheckedChange={(v) => onChange({ mode: v === true ? 'null' : 'value' })} disabled={disabled} aria-label={`${c.name} is NULL`} />
            NULL
          </label>
        )}
        {canDefault && kind !== 'generated' && (
          <label className="flex items-center gap-1.5">
            <Checkbox checked={f.mode === 'default'} onCheckedChange={(v) => onChange({ mode: v === true ? 'default' : 'value' })} disabled={disabled} aria-label={`${c.name} uses default`} />
            Default
          </label>
        )}
      </div>
    </div>
  );
}
