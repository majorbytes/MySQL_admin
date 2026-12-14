/** Client-safe types and the SQL builder for editing server variables. */

export interface VariableRow {
  name: string;
  value: string;
  /** MariaDB: BOOLEAN, ENUM, SET, FLAGSET, VARCHAR, INT, BIGINT UNSIGNED, DOUBLE… */
  type?: string;
  readOnly?: boolean;
  /** Allowed values (ENUM / BOOLEAN / SET / FLAGSET). */
  values?: string[] | null;
  min?: string | null;
  max?: string | null;
  comment?: string;
  /** MySQL: where the current value came from (COMPILED, DYNAMIC, PERSISTED, GLOBAL…). */
  source?: string;
}

export const NUMERIC = /^(TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|DOUBLE|DECIMAL)( UNSIGNED)?$/;

/** A variable name as SHOW VARIABLES lists it: letters, digits, _ and . (component variables). */
export const VARIABLE_NAME = /^[A-Za-z0-9_.]{1,128}$/;

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;

/**
 * The value as SQL: DEFAULT, a bare number for numeric variables, otherwise a string literal
 * (MySQL and MariaDB accept 'ON', 'ROW' and the like as strings). Returns an error text when the
 * value can't be right, so the server isn't asked at all.
 */
export function variableLiteral(row: VariableRow, raw: string, useDefault: boolean): { sql: string } | { error: string } {
  if (useDefault) return { sql: 'DEFAULT' };
  const v = raw.trim();
  const numericType = row.type ? NUMERIC.test(row.type) : /^-?\d+(\.\d+)?$/.test(row.value);
  if (numericType) {
    if (!/^-?\d+(\.\d+)?$/.test(v)) return { error: 'Enter a number (no K/M/G suffixes here: 64M is 67108864).' };
    if (row.min != null && row.min !== '' && Number(v) < Number(row.min)) return { error: `The minimum is ${row.min}.` };
    if (row.max != null && row.max !== '' && Number(v) > Number(row.max)) return { error: `The maximum is ${row.max}.` };
    return { sql: v };
  }
  if ((row.type === 'ENUM' || row.type === 'BOOLEAN') && row.values?.length && !row.values.some((x) => x.toLowerCase() === v.toLowerCase())) {
    return { error: `Choose one of: ${row.values.join(', ')}.` };
  }
  if (row.type === 'SET' && row.values?.length) {
    const bad = v.split(',').map((x) => x.trim()).filter((x) => x && !row.values!.some((y) => y.toLowerCase() === x.toLowerCase()));
    if (bad.length) return { error: `Not allowed: ${bad.join(', ')}.` };
  }
  if (v.length > 10_000) return { error: 'The value is too long.' };
  return { sql: quote(v) };
}

export const setVariableSql = (name: string, literal: string, persist: boolean) => `SET ${persist ? 'PERSIST' : 'GLOBAL'} ${name} = ${literal}`;
