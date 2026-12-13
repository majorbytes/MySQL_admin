import { z } from 'zod';
import { quoteId } from './ddl';

/** Client-safe types and the pure SQL builder for foreign keys (the preview and the server use the same one). */

export const FK_ACTIONS = ['RESTRICT', 'CASCADE', 'SET NULL', 'NO ACTION'] as const;
export type FkAction = (typeof FK_ACTIONS)[number];

export interface ForeignKey {
  name: string;
  columns: string[];
  refDatabase: string;
  refTable: string;
  refColumns: string[];
  onDelete: FkAction;
  onUpdate: FkAction;
}

/** A constraint on another table that points at this one. */
export interface IncomingForeignKey extends ForeignKey {
  database: string;
  table: string;
}

export interface RelationColumn {
  name: string;
  columnType: string;
  nullable: boolean;
  /** Leftmost column of some index (InnoDB needs an index on referenced columns). */
  indexed: boolean;
  /** Part of the primary key or a unique key. */
  unique: boolean;
  /** Part of the primary key. */
  primary: boolean;
}

export interface RelationTarget {
  engine: string | null;
  columns: RelationColumn[];
}

const ident = z.string().min(1).max(64).refine((s) => !/[\u0000]/.test(s), 'Invalid name');

export const ForeignKeySchema = z
  .object({
    name: z.string().max(64),
    columns: z.array(ident).min(1, 'Choose at least one column').max(16),
    refDatabase: ident,
    refTable: ident,
    refColumns: z.array(ident).min(1).max(16),
    onDelete: z.enum(FK_ACTIONS),
    onUpdate: z.enum(FK_ACTIONS),
  })
  .refine((f) => f.columns.length === f.refColumns.length, 'Each column needs a referenced column')
  .refine((f) => new Set(f.columns).size === f.columns.length, 'A column is used twice');

/** `FOREIGN KEY (…) REFERENCES …` with the database left out when it's the table's own. */
export function foreignKeyClause(fk: ForeignKey, ownDatabase: string): string {
  const ref = fk.refDatabase === ownDatabase ? quoteId(fk.refTable) : `${quoteId(fk.refDatabase)}.${quoteId(fk.refTable)}`;
  return (
    `${fk.name ? `CONSTRAINT ${quoteId(fk.name)} ` : ''}FOREIGN KEY (${fk.columns.map(quoteId).join(', ')}) ` +
    `REFERENCES ${ref} (${fk.refColumns.map(quoteId).join(', ')}) ON DELETE ${fk.onDelete} ON UPDATE ${fk.onUpdate}`
  );
}

/**
 * Statements for add / drop / replace. Replacing a constraint under the same name needs two
 * ALTERs: some MySQL versions reject DROP and ADD of the same constraint name in one statement.
 */
export function foreignKeyStatements(database: string, table: string, change: { drop?: string; add?: ForeignKey }): string[] {
  const t = quoteId(table);
  const { drop, add } = change;
  if (drop && add && (!add.name || add.name === drop)) {
    return [`ALTER TABLE ${t} DROP FOREIGN KEY ${quoteId(drop)}`, `ALTER TABLE ${t} ADD ${foreignKeyClause(add, database)}`];
  }
  const parts = [...(drop ? [`DROP FOREIGN KEY ${quoteId(drop)}`] : []), ...(add ? [`ADD ${foreignKeyClause(add, database)}`] : [])];
  return parts.length ? [`ALTER TABLE ${t} ${parts.join(', ')}`] : [];
}
