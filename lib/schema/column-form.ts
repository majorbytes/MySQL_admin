// Turns information_schema column metadata into an editable ColumnDef.
// MySQL and MariaDB report COLUMN_DEFAULT differently, so this is dialect-aware:
//   MySQL 8:  literal defaults unquoted (abc, 0); expressions flagged by EXTRA "DEFAULT_GENERATED";
//             NULL means "DEFAULT NULL" (nullable) or "no default" (NOT NULL).
//   MariaDB:  string literals quoted ('abc'), DEFAULT NULL reported as the text NULL,
//             expressions unquoted (current_timestamp()), SQL NULL = no default.
import type { ColumnInfo } from '@/lib/explorer/types';
import type { ColumnDef, DefaultKind } from './types';

export type Dialect = 'mysql' | 'mariadb';

const isGenerated = (c: ColumnInfo) => !!c.generationExpression || /\b(VIRTUAL|STORED|PERSISTENT)\b/i.test(c.extra);
export const isEditableColumn = (c: ColumnInfo) => !isGenerated(c);

function parseDefault(c: ColumnInfo, dialect: Dialect): { kind: DefaultKind; value: string } {
  const raw = c.defaultValue;
  if (dialect === 'mariadb') {
    if (raw == null) return { kind: 'none', value: '' };
    if (raw === 'NULL') return { kind: 'null', value: '' };
    if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
      return { kind: 'value', value: raw.slice(1, -1).replace(/''/g, "'").replace(/\\\\/g, '\\') };
    }
    if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(raw)) return { kind: 'value', value: raw };
    return { kind: 'expression', value: raw };
  }
  if (raw == null) return c.nullable ? { kind: 'null', value: '' } : { kind: 'none', value: '' };
  if (/DEFAULT_GENERATED/i.test(c.extra) || /^current_timestamp(\(\d*\))?$/i.test(raw)) {
    return { kind: 'expression', value: raw };
  }
  return { kind: 'value', value: raw };
}

export function columnInfoToDef(c: ColumnInfo, dialect: Dialect): ColumnDef {
  const d = parseDefault(c, dialect);
  const onUpdate = /on update ([a-z_]+(\(\d*\))?)/i.exec(c.extra)?.[1] ?? null;
  return {
    name: c.name,
    type: c.columnType,
    nullable: c.nullable,
    defaultKind: d.kind,
    defaultValue: d.value,
    autoIncrement: /auto_increment/i.test(c.extra),
    onUpdate,
    collation: c.collation,
    comment: c.comment,
  };
}

export const emptyColumnDef = (): ColumnDef => ({
  name: '',
  type: 'varchar(255)',
  nullable: true,
  defaultKind: 'null',
  defaultValue: '',
  autoIncrement: false,
  onUpdate: null,
  collation: null,
  comment: '',
});

export const COMMON_TYPES = [
  'int', 'int unsigned', 'bigint', 'bigint unsigned', 'tinyint(1)', 'smallint', 'decimal(10,2)',
  'double', 'float', 'varchar(255)', 'char(36)', 'text', 'mediumtext', 'longtext', 'json',
  'date', 'datetime', 'timestamp', 'time', 'year', 'blob', 'longblob', "enum('a','b')",
];
