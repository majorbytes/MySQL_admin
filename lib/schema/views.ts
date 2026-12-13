import { z } from 'zod';
import { quoteId } from './ddl';
import { definerClause } from './programs';

/** Client-safe view definition and CREATE [OR REPLACE] VIEW builder (preview and server share it). */

export const VIEW_ALGORITHMS = ['UNDEFINED', 'MERGE', 'TEMPTABLE'] as const;
export const CHECK_OPTIONS = ['NONE', 'CASCADED', 'LOCAL'] as const;

const ident = z.string().trim().min(1, 'Enter a view name').max(64, 'Max 64 characters');

export const ViewSchema = z.object({
  name: ident,
  orReplace: z.boolean(),
  algorithm: z.enum(VIEW_ALGORITHMS),
  definer: z
    .string()
    .trim()
    .max(300)
    .refine((s) => s === '' || /^[^@\s]*@[^@\s]+$/.test(s.replace(/[`']/g, '')), 'Use the form user@host, or leave empty for yourself'),
  security: z.enum(['DEFINER', 'INVOKER']),
  /** Optional column names, comma separated. */
  columns: z.string().trim().max(10_000),
  select: z
    .string()
    .trim()
    .min(1, 'Write the SELECT statement')
    .max(1_000_000)
    .transform((s) => s.replace(/;\s*$/, '').trim())
    .refine((s) => /^(\(|select\b|with\b|values\b|table\b)/i.test(s), 'The view must be defined by a SELECT statement'),
  checkOption: z.enum(CHECK_OPTIONS),
});
export type ViewDef = z.input<typeof ViewSchema>;

export function viewColumns(list: string): string[] {
  return list
    .split(',')
    .map((s) => s.trim().replace(/^`|`$/g, ''))
    .filter(Boolean);
}

export function viewSql(v: z.infer<typeof ViewSchema>): string {
  const cols = viewColumns(v.columns);
  return [
    `CREATE ${v.orReplace ? 'OR REPLACE ' : ''}ALGORITHM=${v.algorithm} ${definerClause(v.definer)}SQL SECURITY ${v.security}`,
    `VIEW ${quoteId(v.name)}${cols.length ? ` (${cols.map(quoteId).join(', ')})` : ''} AS`,
    v.select,
    ...(v.checkOption !== 'NONE' ? [`WITH ${v.checkOption} CHECK OPTION`] : []),
  ].join('\n');
}
