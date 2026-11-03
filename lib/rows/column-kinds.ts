// Column classification shared by the row editor (browser) and the server.
import type { ColumnInfo } from '@/lib/explorer/types';

const GEOMETRY = /^(geometry|point|linestring|polygon|multipoint|multilinestring|multipolygon|geometrycollection|geomcollection)$/i;

/** Values travel as bytes (shown/edited as hex). */
export const isBinaryType = (dataType: string) =>
  /^(tiny|medium|long)?blob$|^(var)?binary$|^bit$/i.test(dataType) || GEOMETRY.test(dataType);

export const isGeometryType = (dataType: string) => GEOMETRY.test(dataType);

export const isGeneratedColumn = (c: Pick<ColumnInfo, 'extra' | 'generationExpression'>) =>
  !!c.generationExpression || /\b(VIRTUAL|STORED|PERSISTENT)\b/i.test(c.extra);

export const isAutoIncrement = (c: Pick<ColumnInfo, 'extra'>) => /auto_increment/i.test(c.extra);

/** Optimistic-concurrency comparisons are unreliable for these (JSON vs string, float rounding, geometry). */
export const isComparable = (dataType: string) => !/^(json|float|double|real)$/i.test(dataType) && !GEOMETRY.test(dataType);

export type EditorKind = 'text' | 'longtext' | 'json' | 'enum' | 'binary' | 'generated';

export function editorKind(c: ColumnInfo): EditorKind {
  if (isGeneratedColumn(c)) return 'generated';
  if (isBinaryType(c.dataType)) return 'binary';
  if (c.dataType === 'json') return 'json';
  if (c.dataType === 'enum') return 'enum';
  if (/text$/.test(c.dataType)) return 'longtext';
  return 'text';
}

/** enum('a','it''s') → ['a', "it's"] */
export function parseEnumValues(columnType: string): string[] {
  const body = /^enum\((.*)\)$/i.exec(columnType.trim())?.[1] ?? '';
  const out: string[] = [];
  const re = /'((?:[^']|'')*)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) out.push(m[1].replace(/''/g, "'").replace(/\\\\/g, '\\'));
  return out;
}

export const hasDefault = (c: ColumnInfo) => c.defaultValue !== null || c.nullable || isAutoIncrement(c);
