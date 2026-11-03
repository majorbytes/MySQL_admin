import { Types, type FieldPacket } from 'mysql2';
import type { CellValue, ColumnMeta } from './types';

const MAX_CELL_CHARS = 64_000;
const TYPE_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(Types as unknown as Record<string, number>).map(([k, v]) => [v, k]),
);
const NOT_NULL_FLAG = 1;
const PRI_KEY_FLAG = 2;

export function serializeCell(v: unknown): CellValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    return v.length > MAX_CELL_CHARS
      ? { $text: true, length: v.length, preview: v.slice(0, MAX_CELL_CHARS) }
      : v;
  }
  if (typeof v === 'bigint') return v.toString();
  if (Buffer.isBuffer(v)) {
    return { $binary: true, length: v.length, hex: v.subarray(0, 64).toString('hex') };
  }
  if (v instanceof Date) return v.toISOString(); // unreachable with dateStrings: true
  return JSON.stringify(v); // JSON columns, GEOMETRY
}

export function toColumnMeta(fields: FieldPacket[]): ColumnMeta[] {
  return fields.map((f) => {
    const typeId = (f as { columnType?: number }).columnType ?? f.type ?? -1;
    const flags = Number(f.flags ?? 0);
    return {
      name: f.name,
      type: TYPE_NAMES[typeId] ?? `TYPE_${typeId}`,
      table: f.orgTable || f.table || null,
      nullable: (flags & NOT_NULL_FLAG) === 0,
      primaryKey: (flags & PRI_KEY_FLAG) !== 0,
    };
  });
}
