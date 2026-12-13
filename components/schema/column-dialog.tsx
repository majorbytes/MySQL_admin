'use client';
import { useId, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAlterTable, type AlterSuccess } from '@/hooks/use-alter-table';
import { COMMON_TYPES, columnInfoToDef, emptyColumnDef, type Dialect } from '@/lib/schema/column-form';
import { isStringType } from '@/lib/schema/ddl';
import { ColumnDefSchema, type AlterOp, type AlterOptions, type ColumnDef, type DefaultKind, type Position } from '@/lib/schema/types';
import type { ColumnInfo, TableStructure } from '@/lib/explorer/types';
import { AlterFooter } from './alter-footer';

interface Props {
  database: string;
  structure: TableStructure;
  dialect: Dialect;
  /** undefined = add a new column */
  column?: ColumnInfo;
  /** Add: start with this position (phpMyAdmin's "Add column after …") */
  initialPosition?: 'first' | 'end' | { after: string };
  onClose: () => void;
  onDone: (r: AlterSuccess) => void;
}

const DEFAULT_LABELS: Record<DefaultKind, string> = {
  none: 'No default',
  null: 'NULL',
  value: 'Value',
  expression: 'Expression',
};

export function ColumnDialog({ database, structure, dialect, column, initialPosition, onClose, onDone }: Props) {
  const isEdit = !!column;
  const [def, setDef] = useState<ColumnDef>(() => (column ? columnInfoToDef(column, dialect) : emptyColumnDef()));
  // Edit: keep position unless changed. Add: append at the end.
  const [position, setPosition] = useState<string>(
    !initialPosition || initialPosition === 'end' ? 'keep' : initialPosition === 'first' ? 'first' : `after:${initialPosition.after}`,
  );
  const [options, setOptions] = useState<AlterOptions>({ algorithm: 'DEFAULT', lock: 'DEFAULT' });
  const { apply, pending, error } = useAlterTable(database, structure.table.name);
  const typesId = useId();

  const set = <K extends keyof ColumnDef>(k: K, v: ColumnDef[K]) => setDef((d) => ({ ...d, [k]: v }));
  const parsed = ColumnDefSchema.safeParse(def);
  const fieldError = (k: keyof ColumnDef) =>
    parsed.success ? undefined : parsed.error.issues.find((i) => i.path[0] === k)?.message;

  const pos: Position = position === 'keep' ? null : position === 'first' ? 'first' : { after: position.slice(6) };
  const ops: AlterOp[] | null = !parsed.success
    ? null
    : isEdit
      ? [{ op: 'modifyColumn', from: column!.name, column: parsed.data, position: pos }]
      : [{ op: 'addColumn', column: parsed.data, position: pos }];

  const isTemporal = /^(datetime|timestamp)\b/i.test(def.type.trim());
  const others = structure.columns.filter((c) => c.name !== column?.name);

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? <>Edit column <span className="font-mono">{column!.name}</span></> : 'Add column'}</DialogTitle>
          <DialogDescription>
            Table <span className="font-mono">{structure.table.name}</span>. Changes run as a single ALTER TABLE.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="col-name" error={fieldError('name')}>
            <Input id="col-name" value={def.name} onChange={(e) => set('name', e.target.value)} className="font-mono" autoFocus={!isEdit} aria-invalid={!!fieldError('name')} />
          </Field>
          <Field label="Type" htmlFor="col-type" error={fieldError('type')} hint="e.g. varchar(255), int unsigned, decimal(10,2)">
            <Input id="col-type" list={typesId} value={def.type} onChange={(e) => set('type', e.target.value)} className="font-mono" aria-invalid={!!fieldError('type')} />
            <datalist id={typesId}>{COMMON_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
          </Field>

          <Field label="Default" htmlFor="col-default" error={fieldError('defaultKind') ?? fieldError('defaultValue')}>
            <div className="flex gap-2">
              <Select
                value={def.defaultKind}
                onValueChange={(v) => setDef((d) => ({ ...d, defaultKind: v as DefaultKind, nullable: v === 'null' ? true : d.nullable }))}
              >
                <SelectTrigger id="col-default" className="w-36 shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(DEFAULT_LABELS) as DefaultKind[]).map((k) => <SelectItem key={k} value={k}>{DEFAULT_LABELS[k]}</SelectItem>)}
                </SelectContent>
              </Select>
              {(def.defaultKind === 'value' || def.defaultKind === 'expression') && (
                <Input
                  value={def.defaultValue}
                  onChange={(e) => set('defaultValue', e.target.value)}
                  placeholder={def.defaultKind === 'expression' ? 'CURRENT_TIMESTAMP' : 'value'}
                  className="font-mono"
                  aria-label="Default value"
                />
              )}
            </div>
          </Field>

          <Field label="Position" htmlFor="col-position">
            <Select value={position} onValueChange={setPosition}>
              <SelectTrigger id="col-position"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="keep">{isEdit ? 'Keep current position' : 'At the end'}</SelectItem>
                <SelectItem value="first">First</SelectItem>
                {others.map((c) => <SelectItem key={c.name} value={`after:${c.name}`}>After {c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>

          {isStringType(def.type) && (
            <Field label="Collation" htmlFor="col-collation" hint="Blank = table default">
              <Input id="col-collation" value={def.collation ?? ''} onChange={(e) => set('collation', e.target.value.trim() || null)} className="font-mono" placeholder={structure.table.collation ?? ''} />
            </Field>
          )}

          <Field label="Comment" htmlFor="col-comment" className={isStringType(def.type) ? '' : 'sm:col-span-2'}>
            <Input id="col-comment" value={def.comment} onChange={(e) => set('comment', e.target.value)} />
          </Field>

          <div className="flex flex-wrap gap-x-6 gap-y-3 sm:col-span-2">
            <Check id="nullable" label="Nullable" checked={def.nullable} onChange={(v) => setDef((d) => ({ ...d, nullable: v, defaultKind: !v && d.defaultKind === 'null' ? 'none' : d.defaultKind }))} />
            <Check id="ai" label="AUTO_INCREMENT" checked={def.autoIncrement} onChange={(v) => set('autoIncrement', v)} error={fieldError('autoIncrement')} />
            {(isTemporal || def.onUpdate) && (
              <Check id="onupd" label="ON UPDATE CURRENT_TIMESTAMP" checked={!!def.onUpdate} onChange={(v) => set('onUpdate', v ? (column ? columnInfoToDef(column, dialect).onUpdate : null) ?? 'CURRENT_TIMESTAMP' : null)} />
            )}
          </div>
        </div>

        <AlterFooter
          table={structure.table.name}
          ops={ops}
          options={options}
          onOptionsChange={setOptions}
          rowEstimate={structure.table.rowEstimate}
          pending={pending}
          error={error}
          applyLabel={isEdit ? 'Save column' : 'Add column'}
          onCancel={onClose}
          onApply={() => ops && apply(ops, options, onDone)}
        />
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, htmlFor, hint, error, className, children }: { label: string; htmlFor?: string; hint?: string; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`space-y-1.5 ${className ?? ''}`}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Check({ id, label, checked, onChange, error }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
        <Label htmlFor={id} className="font-normal">{label}</Label>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
