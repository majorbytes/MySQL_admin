import 'server-only';
import mysql from 'mysql2/promise';
import { z } from 'zod';
import { quoteId } from '@/lib/schema/ddl';
import type { ColumnInfo } from './types';

/** Database › Search, like phpMyAdmin's: find a value in many tables at once. */

export const SEARCH_MODES = ['any', 'all', 'phrase', 'regexp'] as const;

export const SearchCriteriaSchema = z.object({
  term: z.string().trim().min(1, 'Enter something to search for').max(1000),
  mode: z.enum(SEARCH_MODES),
  /** Only search columns with this name (empty: all columns). */
  column: z.string().trim().max(64),
});
export type SearchCriteria = z.infer<typeof SearchCriteriaSchema>;

/** Types that can't usefully be matched as text. */
const SKIP = /^(tinyblob|blob|mediumblob|longblob|binary|varbinary|geometry|point|linestring|polygon|multipoint|multilinestring|multipolygon|geometrycollection|geomcollection|vector)$/i;
const TEXTUAL = /^(char|varchar|tinytext|text|mediumtext|longtext|enum|set|json)$/i;

export function searchableColumns(columns: ColumnInfo[], criteria: SearchCriteria): ColumnInfo[] {
  const want = criteria.column.toLowerCase();
  return columns.filter((c) => !SKIP.test(c.dataType) && (!want || c.name.toLowerCase() === want));
}

/** `\` and `_` are literal; `%` stays a wildcard, as in phpMyAdmin. */
const likeValue = (w: string) => `%${w.replace(/[\\_]/g, '\\$&')}%`;

/**
 * WHERE clause and values for one table. Text columns are compared directly (so their collation
 * decides case-sensitivity); numbers and dates are compared as text.
 */
export function searchWhere(columns: ColumnInfo[], criteria: SearchCriteria): { where: string; values: string[] } | null {
  if (!columns.length) return null;
  const expr = (c: ColumnInfo) => (TEXTUAL.test(c.dataType) ? quoteId(c.name) : `CAST(${quoteId(c.name)} AS CHAR)`);
  const values: string[] = [];
  const anyColumn = (op: 'LIKE' | 'REGEXP', value: string) => {
    const parts = columns.map((c) => {
      values.push(value);
      return `${expr(c)} ${op} ?`;
    });
    return `(${parts.join(' OR ')})`;
  };
  const words = criteria.term.split(/\s+/).filter(Boolean);
  let where: string;
  switch (criteria.mode) {
    case 'phrase':
      where = anyColumn('LIKE', likeValue(criteria.term));
      break;
    case 'regexp':
      where = anyColumn('REGEXP', criteria.term);
      break;
    case 'all':
      where = words.map((w) => anyColumn('LIKE', likeValue(w))).join(' AND ');
      break;
    default:
      where = words.map((w) => anyColumn('LIKE', likeValue(w))).join(' OR ');
  }
  return { where, values };
}

/** The statement shown in "Open in SQL" (values inlined, readable). */
export const displaySql = (table: string, w: { where: string; values: string[] }) =>
  mysql.format(`SELECT * FROM ${quoteId(table)} WHERE ${w.where}`, w.values);
