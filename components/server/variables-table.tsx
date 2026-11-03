'use client';
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

/** Filterable name/value list (Variables and "All status variables"). */
export function VariablesTable({ data, label }: { data: Record<string, string>; label: string }) {
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/\s+/g, '_');
    return Object.entries(data)
      .filter(([k, v]) => !needle || k.toLowerCase().includes(needle) || v.toLowerCase().includes(needle))
      .sort(([a], [b]) => a.localeCompare(b));
  }, [data, q]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute top-2 left-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Containing the word:" aria-label={`Filter ${label}`} className="h-8 pl-8" type="search" />
        </div>
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {rows.length} of {Object.keys(data).length}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="pma-table min-w-0">
          <thead>
            <tr>
              <th>{label}</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td className="font-mono text-xs">{k}</td>
                <td className="max-w-[48rem] font-mono text-xs break-all whitespace-pre-wrap">{v === '' ? <span className="text-muted-foreground">(empty)</span> : v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
