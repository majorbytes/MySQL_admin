import type { CellValue } from '@/lib/query/types';
import type { TableStructure } from '@/lib/explorer/types';
import type { WireValue } from './types';

export type RowKey = Record<string, WireValue>;

/**
 * Primary-key values of a grid row, as wire values. Returns null when a key value can't be
 * represented exactly (e.g. a binary key longer than the 64-byte preview).
 */
export function keyFromCells(s: TableStructure, row: CellValue[]): RowKey | null {
  const key: RowKey = {};
  for (const k of s.primaryKey) {
    const i = s.columns.findIndex((c) => c.name === k);
    const v = row[i];
    if (v === null || v === undefined) return null;
    if (typeof v === 'string' || typeof v === 'number') key[k] = { kind: 'text', text: String(v) };
    else if ('$binary' in v && v.length <= 64) key[k] = { kind: 'hex', hex: v.hex };
    else return null;
  }
  return key;
}

export const keyId = (key: RowKey) => JSON.stringify(Object.keys(key).sort().map((k) => [k, key[k]]));
