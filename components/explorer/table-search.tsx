'use client';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel } from '@/components/pma/panel';
import { FILTER_OPS, VALUELESS_OPS, type Filter, type FilterOp, type TableStructure } from '@/lib/explorer/types';
import { cn } from '@/lib/utils';

// phpMyAdmin's operator labels for the "Search" (query by example) form
const OP_LABELS: Record<FilterOp, string> = {
  eq: '=', neq: '!=', lt: '<', lte: '<=', gt: '>', gte: '>=',
  contains: 'LIKE %...%', starts: 'LIKE ...%', ends: 'LIKE %...', in: 'IN (...)',
  null: 'IS NULL', notnull: 'IS NOT NULL',
};
const MAX_FILTERS = 10;
const cell = 'h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** "Do a query by example": one row per column; filled rows become Browse filters (AND). */
export function TableSearch({ database, structure }: { database: string; structure: TableStructure }) {
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, { op: FilterOp; value: string }>>(() =>
    Object.fromEntries(structure.columns.map((c) => [c.name, { op: /char|text|enum|set|json/i.test(c.dataType) ? 'contains' : 'eq', value: '' }])),
  );
  const [sort, setSort] = useState('');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const filters: Filter[] = [];
    for (const c of structure.columns) {
      const r = rows[c.name];
      if (VALUELESS_OPS.has(r.op) || r.value !== '') filters.push({ column: c.name, op: r.op, value: VALUELESS_OPS.has(r.op) ? '' : r.value });
    }
    if (filters.length > MAX_FILTERS) return setError(`At most ${MAX_FILTERS} conditions at once.`);
    const p = new URLSearchParams();
    if (filters.length) p.set('filters', JSON.stringify(filters));
    if (sort) {
      p.set('sort', sort);
      if (dir === 'desc') p.set('dir', 'desc');
    }
    const qs = p.toString();
    router.push(`/db/${encodeURIComponent(database)}/tables/${encodeURIComponent(structure.table.name)}${qs ? `?${qs}` : ''}`);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Panel title="Do a &quot;query by example&quot; (wildcard: &quot;%&quot;)" icon={<Search className="h-4 w-4" aria-hidden />} bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="pma-table">
            <thead>
              <tr>
                <th>Column</th>
                <th>Type</th>
                <th>Collation</th>
                <th>Operator</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {structure.columns.map((c) => {
                const r = rows[c.name];
                const set = (patch: Partial<typeof r>) => setRows((s) => ({ ...s, [c.name]: { ...s[c.name], ...patch } }));
                const valueless = VALUELESS_OPS.has(r.op);
                return (
                  <tr key={c.name}>
                    <th scope="row" className="!bg-transparent font-mono font-normal">{c.name}</th>
                    <td className="font-mono text-xs">{c.columnType}</td>
                    <td className="font-mono text-xs">{c.collation ?? ''}</td>
                    <td>
                      <select value={r.op} onChange={(e) => set({ op: e.target.value as FilterOp })} aria-label={`Operator for ${c.name}`} className={cn(cell, 'w-36')}>
                        {FILTER_OPS.map((o) => <option key={o} value={o}>{OP_LABELS[o]}</option>)}
                      </select>
                    </td>
                    <td>
                      <Input
                        value={valueless ? '' : r.value}
                        disabled={valueless}
                        onChange={(e) => set({ value: e.target.value })}
                        placeholder={r.op === 'in' ? 'a, b, c' : ''}
                        aria-label={`Value for ${c.name}`}
                        className="h-8 w-72 font-mono"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Options" className="max-w-2xl">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>Order by:</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Order by column" className={cn(cell, 'w-56')}>
            <option value="">None</option>
            {structure.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
          <label className="flex items-center gap-1.5"><input type="radio" name="dir" checked={dir === 'asc'} onChange={() => setDir('asc')} disabled={!sort} /> Ascending</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="dir" checked={dir === 'desc'} onChange={() => setDir('desc')} disabled={!sort} /> Descending</label>
        </div>
      </Panel>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end border-t pt-3">
        <Button type="submit" size="sm">Go</Button>
      </div>
    </form>
  );
}
