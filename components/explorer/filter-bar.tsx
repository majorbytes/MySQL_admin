'use client';
import { useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  FILTER_OPS, FILTER_OP_LABELS, VALUELESS_OPS,
  type ColumnInfo, type Filter, type FilterOp,
} from '@/lib/explorer/types';

interface Props {
  columns: ColumnInfo[];
  filters: Filter[];
  onChange: (filters: Filter[]) => void;
}

export function FilterBar({ columns, filters, onChange }: Props) {
  const [column, setColumn] = useState(columns[0]?.name ?? '');
  const [op, setOp] = useState<FilterOp>('eq');
  const [value, setValue] = useState('');
  const needsValue = !VALUELESS_OPS.has(op);
  const maxed = filters.length >= 10;

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!column || maxed || (needsValue && value === '')) return;
    onChange([...filters, { column, op, value: needsValue ? value : '' }]);
    setValue('');
  };

  return (
    <div className="space-y-2">
      <form onSubmit={add} className="flex flex-wrap items-center gap-2" aria-label="Add filter">
        <Select value={column} onValueChange={setColumn}>
          <SelectTrigger className="h-9 w-48 font-mono text-xs" aria-label="Filter column">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {columns.map((c) => (
              <SelectItem key={c.name} value={c.name} className="font-mono text-xs">{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={op} onValueChange={(v) => setOp(v as FilterOp)}>
          <SelectTrigger className="h-9 w-40" aria-label="Filter operator">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FILTER_OPS.map((o) => (
              <SelectItem key={o} value={o}>{FILTER_OP_LABELS[o]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {needsValue && (
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={op === 'in' ? 'a, b, c' : 'Value'}
            aria-label="Filter value"
            className="h-9 w-56"
          />
        )}
        <Button type="submit" size="sm" variant="secondary" disabled={maxed || (needsValue && value === '')}>
          <Plus className="mr-1 h-4 w-4" aria-hidden /> Add filter
        </Button>
        {filters.length > 0 && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange([])}>
            Clear all
          </Button>
        )}
      </form>

      {filters.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Active filters">
          {filters.map((f, i) => (
            <li key={`${f.column}-${f.op}-${i}`}>
              <Badge variant="secondary" className="gap-1 py-1 font-mono text-xs font-normal">
                {f.column} <span className="text-muted-foreground">{FILTER_OP_LABELS[f.op]}</span>
                {!VALUELESS_OPS.has(f.op) && <span>{JSON.stringify(f.value)}</span>}
                <button
                  type="button"
                  onClick={() => onChange(filters.filter((_, j) => j !== i))}
                  aria-label={`Remove filter on ${f.column}`}
                  className="ml-1 rounded-sm p-0.5 hover:bg-muted-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
