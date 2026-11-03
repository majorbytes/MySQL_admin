// CREATE TABLE request + pure builder, shared by the client preview and the server action.
import { z } from 'zod';
import { columnDefinitionSql, quoteId, quoteString } from './ddl';
import { ColumnDefSchema } from './types';

const identifier = z
  .string()
  .min(1, 'Required')
  .max(64, 'Max 64 characters')
  .refine((s) => s.trim() === s, 'No leading/trailing spaces');
const name = z.string().regex(/^[a-z0-9_]+$/i).max(64);
const engine = name;
const collation = name;

export const CreateTableSchema = z
  .object({
    database: identifier,
    name: identifier,
    columns: z.array(ColumnDefSchema).min(1, 'Add at least one column').max(1000),
    indexes: z
      .array(z.object({ kind: z.enum(['PRIMARY', 'UNIQUE', 'INDEX', 'FULLTEXT', 'SPATIAL']), column: identifier }))
      .max(1000),
    engine: engine.nullable(),
    collation: collation.nullable(),
    comment: z.string().max(2048).default(''),
  })
  .superRefine((d, ctx) => {
    const names = new Set<string>();
    d.columns.forEach((c, i) => {
      const k = c.name.toLowerCase();
      if (names.has(k)) ctx.addIssue({ code: 'custom', path: ['columns', i, 'name'], message: `Duplicate column "${c.name}"` });
      names.add(k);
    });
    for (const ix of d.indexes) {
      if (!names.has(ix.column.toLowerCase())) ctx.addIssue({ code: 'custom', path: ['indexes'], message: `Unknown column "${ix.column}"` });
    }
    const ai = d.columns.filter((c) => c.autoIncrement);
    if (ai.length > 1) ctx.addIssue({ code: 'custom', path: ['columns'], message: 'Only one AUTO_INCREMENT column is allowed' });
    if (ai.length === 1 && !d.indexes.some((ix) => ix.column === ai[0].name)) {
      ctx.addIssue({ code: 'custom', path: ['columns'], message: `AUTO_INCREMENT column "${ai[0].name}" must be indexed (e.g. PRIMARY)` });
    }
  });
export type CreateTableInput = z.input<typeof CreateTableSchema>;

export function createTableSql(d: z.infer<typeof CreateTableSchema>): string {
  const lines = d.columns.map((c) => '  ' + columnDefinitionSql(c));
  const primary = d.indexes.filter((i) => i.kind === 'PRIMARY').map((i) => quoteId(i.column));
  if (primary.length) lines.push(`  PRIMARY KEY (${primary.join(', ')})`);
  for (const ix of d.indexes) {
    if (ix.kind === 'PRIMARY') continue;
    const kw = ix.kind === 'INDEX' ? 'INDEX' : `${ix.kind} INDEX`;
    lines.push(`  ${kw} (${quoteId(ix.column)})`);
  }
  const opts = [d.engine && `ENGINE=${d.engine}`, d.collation && `DEFAULT COLLATE=${d.collation}`, d.comment && `COMMENT=${quoteString(d.comment)}`]
    .filter(Boolean)
    .join(' ');
  return `CREATE TABLE ${quoteId(d.name)} (\n${lines.join(',\n')}\n)${opts ? ' ' + opts : ''}`;
}
