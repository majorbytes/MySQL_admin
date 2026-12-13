'use client';
import { useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAlterTable, type AlterSuccess } from '@/hooks/use-alter-table';
import { AlterOpSchema, INDEX_KINDS, type AlterOp, type AlterOptions, type IndexKind } from '@/lib/schema/types';
import type { TableStructure } from '@/lib/explorer/types';
import { AlterFooter } from './alter-footer';

interface Props {
  database: string;
  structure: TableStructure;
  onClose: () => void;
  onDone: (r: AlterSuccess) => void;
  /** Pre-fill (from "Create an index on N columns", "With selected → Index", or Edit) */
  initial?: { kind: IndexKind; name: string; columns: { name: string; length: number | null }[] };
  /** Edit: the index being replaced (dropped and re-added in the same ALTER) */
  replace?: string;
}

const KIND_LABELS: Record<IndexKind, string> = {
  INDEX: 'Index',
  UNIQUE: 'Unique',
  FULLTEXT: 'Fulltext',
  SPATIAL: 'Spatial',
  PRIMARY: 'Primary key',
};
const needsPrefix = (dataType: string) => /text|blob/i.test(dataType);

export function IndexDialog({ database, structure, onClose, onDone, initial, replace }: Props) {
  // Replacing the primary key frees the PRIMARY slot
  const hasPk = structure.primaryKey.length > 0 && replace !== 'PRIMARY';
  const [kind, setKind] = useState<IndexKind>(initial?.kind ?? (hasPk ? 'INDEX' : 'PRIMARY'));
  const [name, setName] = useState(initial?.name ?? '');
  const [cols, setCols] = useState<{ name: string; length: number | null }[]>(initial?.columns ?? []);
  const [options, setOptions] = useState<AlterOptions>({ algorithm: 'DEFAULT', lock: 'DEFAULT' });
  const { apply, pending, error } = useAlterTable(database, structure.table.name);

  const typeOf = (n: string) => structure.columns.find((c) => c.name === n)?.dataType ?? '';
  const available = structure.columns.filter((c) => !cols.some((x) => x.name === c.name));
  const parsed = AlterOpSchema.safeParse({ op: 'addIndex', kind, name: kind === 'PRIMARY' ? '' : name, columns: cols });
  const ops: AlterOp[] | null = parsed.success
    ? [...(replace ? [{ op: 'dropIndex' as const, name: replace }] : []), parsed.data]
    : null;
  const missingPrefix = kind !== 'FULLTEXT' && cols.some((c) => needsPrefix(typeOf(c.name)) && !c.length);

  const move = (i: number, d: -1 | 1) =>
    setCols((cs) => {
      const next = [...cs];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{replace ? <>Edit index <span className="font-mono">{replace}</span></> : 'Add index'}</DialogTitle>
          <DialogDescription>Column order matters: an index on (a, b) helps filters on a, or on a and b.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ikind">Type</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as IndexKind)}>
              <SelectTrigger id="ikind"><SelectValue /></SelectTrigger>
              <SelectContent>
                {INDEX_KINDS.filter((k) => k !== 'PRIMARY' || !hasPk).map((k) => <SelectItem key={k} value={k}>{KIND_LABELS[k]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {kind !== 'PRIMARY' && (
            <div className="space-y-1.5">
              <Label htmlFor="iname">Name</Label>
              <Input id="iname" value={name} onChange={(e) => setName(e.target.value)} placeholder="auto-generated if blank" className="font-mono" />
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label>Columns</Label>
          {cols.length > 0 && (
            <ol className="space-y-2">
              {cols.map((c, i) => (
                <li key={c.name} className="flex items-center gap-2 rounded-md border px-2 py-1.5">
                  <span className="w-5 text-xs tabular-nums text-muted-foreground">{i + 1}.</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-sm">{c.name}</span>
                  <span className="text-xs text-muted-foreground">{typeOf(c.name)}</span>
                  <Input
                    type="number"
                    min={1}
                    value={c.length ?? ''}
                    onChange={(e) => setCols((cs) => cs.map((x, j) => (j === i ? { ...x, length: e.target.value ? Number(e.target.value) : null } : x)))}
                    placeholder="prefix"
                    aria-label={`Prefix length for ${c.name}`}
                    className="h-8 w-24"
                  />
                  <Button variant="ghost" size="icon" className="h-7 w-7" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${c.name} up`}><ArrowUp className="h-3.5 w-3.5" /></Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7" disabled={i === cols.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${c.name} down`}><ArrowDown className="h-3.5 w-3.5" /></Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setCols((cs) => cs.filter((_, j) => j !== i))} aria-label={`Remove ${c.name}`}><X className="h-3.5 w-3.5" /></Button>
                </li>
              ))}
            </ol>
          )}
          {available.length > 0 && cols.length < 16 && (
            <Select value="" onValueChange={(v) => setCols((cs) => [...cs, { name: v, length: null }])}>
              <SelectTrigger className="w-64" aria-label="Add column to index"><SelectValue placeholder="+ Add column…" /></SelectTrigger>
              <SelectContent>
                {available.map((c) => (
                  <SelectItem key={c.name} value={c.name}>
                    <span className="font-mono">{c.name}</span> <span className="text-xs text-muted-foreground">{c.columnType}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {missingPrefix && (
            <p className="text-xs text-amber-600 dark:text-amber-400">TEXT/BLOB columns need a prefix length (e.g. 100) unless the index is FULLTEXT.</p>
          )}
        </div>

        <AlterFooter
          table={structure.table.name}
          ops={ops}
          options={options}
          onOptionsChange={setOptions}
          rowEstimate={structure.table.rowEstimate}
          pending={pending}
          error={error}
          applyLabel={replace ? 'Save index' : kind === 'PRIMARY' ? 'Add primary key' : 'Add index'}
          onCancel={onClose}
          onApply={() => ops && apply(ops, options, onDone)}
        />
      </DialogContent>
    </Dialog>
  );
}
