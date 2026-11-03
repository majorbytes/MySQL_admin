// Pure DML builders, shared by the server (run as prepared statements: real placeholders,
// no client-side string substitution) and the browser (SQL preview with values inlined).
import { quoteId, quoteString } from '@/lib/schema/ddl';
import type { WireValue } from './types';

export interface Statement {
  sql: string;
  params: WireValue[];
}

const whereKey = (key: Record<string, WireValue>) => {
  const cols = Object.keys(key);
  return { sql: cols.map((c) => `${quoteId(c)} = ?`).join(' AND '), params: cols.map((c) => key[c]) };
};

export function buildInsert(table: string, values: Record<string, WireValue>): Statement {
  const cols = Object.keys(values).filter((c) => values[c].kind !== 'default');
  if (!cols.length) return { sql: `INSERT INTO ${quoteId(table)} () VALUES ()`, params: [] };
  return {
    sql: `INSERT INTO ${quoteId(table)} (${cols.map(quoteId).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    params: cols.map((c) => values[c]),
  };
}

export function buildUpdate(
  table: string,
  key: Record<string, WireValue>,
  set: Record<string, WireValue>,
  original: Record<string, WireValue>,
): Statement {
  const setCols = Object.keys(set);
  const w = whereKey(key);
  const guards = Object.keys(original).map((c) => `${quoteId(c)} <=> ?`); // <=> is NULL-safe
  return {
    sql:
      `UPDATE ${quoteId(table)} SET ${setCols.map((c) => `${quoteId(c)} = ?`).join(', ')}` +
      ` WHERE ${[w.sql, ...guards].join(' AND ')} LIMIT 1`,
    params: [...setCols.map((c) => set[c]), ...w.params, ...Object.keys(original).map((c) => original[c])],
  };
}

export function buildDelete(table: string, keys: Record<string, WireValue>[]): Statement {
  const cols = Object.keys(keys[0]);
  if (cols.length === 1) {
    return {
      sql: `DELETE FROM ${quoteId(table)} WHERE ${quoteId(cols[0])} IN (${keys.map(() => '?').join(', ')}) LIMIT ${keys.length}`,
      params: keys.map((k) => k[cols[0]]),
    };
  }
  const tuple = `(${cols.map(() => '?').join(', ')})`;
  return {
    sql: `DELETE FROM ${quoteId(table)} WHERE (${cols.map(quoteId).join(', ')}) IN (${keys.map(() => tuple).join(', ')}) LIMIT ${keys.length}`,
    params: keys.flatMap((k) => cols.map((c) => k[c])),
  };
}

export function literal(v: WireValue): string {
  switch (v.kind) {
    case 'null':
      return 'NULL';
    case 'default':
      return 'DEFAULT';
    case 'hex':
      return v.hex ? `X'${v.hex}'` : "''";
    case 'text': {
      const t = v.text.length > 200 ? `${v.text.slice(0, 200)}…` : v.text;
      return quoteString(t);
    }
  }
}

/** Preview only: inline parameters, walking the SQL so a `?` inside a quoted identifier is left alone. */
export function inlineParams({ sql, params }: Statement): string {
  let out = '';
  let p = 0;
  let inId = false;
  for (const ch of sql) {
    if (ch === '`') inId = !inId;
    if (ch === '?' && !inId) out += p < params.length ? literal(params[p++]) : '?';
    else out += ch;
  }
  return out;
}
