// Pure DDL builder shared by the client preview and the server action (no mysql2 import,
// so it can run in the browser).
import type { AlterOp, AlterOptions, ColumnDef, Position } from './types';

export const quoteId = (name: string) => '`' + name.replace(/`/g, '``') + '`';

/** String literal for the default sql_mode (backslash is an escape character). */
export const quoteString = (s: string) => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";

export const isStringType = (type: string) => /^(var)?char\b|^(tiny|medium|long)?text\b|^enum\b|^set\b/i.test(type.trim());

export function columnDefinitionSql(c: ColumnDef): string {
  const parts = [quoteId(c.name), c.type.trim()];
  // CHANGE COLUMN resets anything not restated; keep the collation explicit so a
  // rename doesn't silently convert the column to the table's default collation.
  if (c.collation && isStringType(c.type)) parts.push(`COLLATE ${c.collation}`);
  parts.push(c.nullable ? 'NULL' : 'NOT NULL');
  switch (c.defaultKind) {
    case 'null':
      parts.push('DEFAULT NULL');
      break;
    case 'value':
      parts.push(`DEFAULT ${quoteString(c.defaultValue)}`);
      break;
    case 'expression':
      parts.push(`DEFAULT ${c.defaultValue.trim()}`);
      break;
  }
  if (c.onUpdate) parts.push(`ON UPDATE ${c.onUpdate}`);
  if (c.autoIncrement) parts.push('AUTO_INCREMENT');
  if (c.comment) parts.push(`COMMENT ${quoteString(c.comment)}`);
  return parts.join(' ');
}

const positionSql = (p: Position | undefined) =>
  !p ? '' : p === 'first' ? ' FIRST' : ` AFTER ${quoteId(p.after)}`;

const INDEX_KEYWORD = { INDEX: 'INDEX', UNIQUE: 'UNIQUE INDEX', FULLTEXT: 'FULLTEXT INDEX', SPATIAL: 'SPATIAL INDEX' } as const;

export function opToSql(op: AlterOp): string {
  switch (op.op) {
    case 'addColumn':
      return `ADD COLUMN ${columnDefinitionSql(op.column)}${positionSql(op.position)}`;
    case 'modifyColumn':
      return `CHANGE COLUMN ${quoteId(op.from)} ${columnDefinitionSql(op.column)}${positionSql(op.position)}`;
    case 'dropColumn':
      return `DROP COLUMN ${quoteId(op.name)}`;
    case 'addIndex': {
      const cols = op.columns.map((c) => quoteId(c.name) + (c.length ? `(${c.length})` : '')).join(', ');
      if (op.kind === 'PRIMARY') return `ADD PRIMARY KEY (${cols})`;
      const name = op.name?.trim() ? `${quoteId(op.name.trim())} ` : '';
      return `ADD ${INDEX_KEYWORD[op.kind]} ${name}(${cols})`;
    }
    case 'dropIndex':
      return op.name === 'PRIMARY' ? 'DROP PRIMARY KEY' : `DROP INDEX ${quoteId(op.name)}`;
  }
}

export function buildAlterSql(table: string, ops: AlterOp[], opts: AlterOptions): string {
  const clauses = ops.map(opToSql);
  if (opts.algorithm !== 'DEFAULT') clauses.push(`ALGORITHM=${opts.algorithm}`);
  if (opts.lock !== 'DEFAULT') clauses.push(`LOCK=${opts.lock}`);
  return `ALTER TABLE ${quoteId(table)}\n  ${clauses.join(',\n  ')}`;
}

/** Ops that usually force a full table rebuild (worth a warning on big tables). */
export const isLikelyRebuild = (op: AlterOp) =>
  op.op === 'modifyColumn' || op.op === 'dropColumn' || (op.op === 'addIndex' && op.kind === 'PRIMARY') ||
  (op.op === 'dropIndex' && op.name === 'PRIMARY');
