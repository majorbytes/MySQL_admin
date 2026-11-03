import { KeyRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { TableStructure } from '@/lib/explorer/types';

const th = 'sticky top-0 bg-muted px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground';
const td = 'border-t px-3 py-2 align-top';

export function StructureView({ structure }: { structure: TableStructure }) {
  const pk = new Set(structure.primaryKey);
  return (
    <div className="space-y-6">
      <section aria-labelledby="cols-h">
        <h2 id="cols-h" className="mb-2 text-sm font-semibold">Columns ({structure.columns.length})</h2>
        <div className="overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr>
                {['#', 'Name', 'Type', 'Null', 'Default', 'Extra', 'Comment'].map((h) => (
                  <th key={h} scope="col" className={th}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {structure.columns.map((c) => (
                <tr key={c.name} className="hover:bg-muted/40">
                  <td className={`${td} tabular-nums text-muted-foreground`}>{c.position}</td>
                  <th scope="row" className={`${td} text-left font-mono font-medium`}>
                    <span className="inline-flex items-center gap-1.5">
                      {pk.has(c.name) && <KeyRound className="h-3.5 w-3.5 text-amber-500" aria-label="Primary key" />}
                      {c.name}
                      {c.key === 'UNI' && <Badge variant="secondary" className="text-[10px]">UNIQUE</Badge>}
                      {c.key === 'MUL' && <Badge variant="outline" className="text-[10px]">INDEX</Badge>}
                    </span>
                  </th>
                  <td className={`${td} font-mono text-xs`}>{c.columnType}</td>
                  <td className={td}>{c.nullable ? 'Yes' : 'No'}</td>
                  <td className={`${td} font-mono text-xs`}>
                    {c.defaultValue ?? (
                      <span className="italic text-muted-foreground">{c.nullable ? 'NULL' : 'none'}</span>
                    )}
                  </td>
                  <td className={`${td} text-xs`}>
                    {c.extra}
                    {c.generationExpression && (
                      <code className="block text-muted-foreground">AS ({c.generationExpression})</code>
                    )}
                  </td>
                  <td className={`${td} text-muted-foreground`}>{c.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="idx-h">
        <h2 id="idx-h" className="mb-2 text-sm font-semibold">Indexes ({structure.indexes.length})</h2>
        {structure.indexes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No indexes.</p>
        ) : (
          <div className="overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  {['Name', 'Type', 'Unique', 'Columns'].map((h) => (
                    <th key={h} scope="col" className={th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {structure.indexes.map((i) => (
                  <tr key={i.name} className="hover:bg-muted/40">
                    <th scope="row" className={`${td} text-left font-mono font-medium`}>{i.name}</th>
                    <td className={td}>{i.type}</td>
                    <td className={td}>{i.unique ? 'Yes' : 'No'}</td>
                    <td className={`${td} font-mono text-xs`}>
                      {i.columns.map((c) => (c.name ?? '(expression)') + (c.subPart ? `(${c.subPart})` : '')).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
