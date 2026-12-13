import 'server-only';
import type { RowDataPacket } from 'mysql2/promise';
import { withConnection } from '@/lib/db/connection';
import type { FkAction, ForeignKey, IncomingForeignKey, RelationTarget } from '@/lib/schema/foreign-keys';

const str = (v: unknown) => (v == null ? '' : Buffer.isBuffer(v) ? v.toString('utf8') : String(v));

const FK_SQL = `
SELECT k.TABLE_SCHEMA AS db, k.TABLE_NAME AS tbl, k.CONSTRAINT_NAME AS name, k.COLUMN_NAME AS col,
       k.REFERENCED_TABLE_SCHEMA AS ref_db, k.REFERENCED_TABLE_NAME AS ref_tbl, k.REFERENCED_COLUMN_NAME AS ref_col,
       r.DELETE_RULE AS on_delete, r.UPDATE_RULE AS on_update
FROM information_schema.KEY_COLUMN_USAGE k
JOIN information_schema.REFERENTIAL_CONSTRAINTS r
  ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME
WHERE k.REFERENCED_TABLE_NAME IS NOT NULL AND %WHERE%
ORDER BY k.TABLE_SCHEMA, k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`;

const rule = (v: unknown): FkAction => {
  const s = str(v).toUpperCase();
  return (['RESTRICT', 'CASCADE', 'SET NULL', 'NO ACTION'] as const).find((a) => a === s) ?? 'RESTRICT';
};

function group(rows: RowDataPacket[]): IncomingForeignKey[] {
  const map = new Map<string, IncomingForeignKey>();
  for (const r of rows) {
    const key = `${str(r.db)}\u0000${str(r.tbl)}\u0000${str(r.name)}`;
    let fk = map.get(key);
    if (!fk) {
      fk = {
        database: str(r.db), table: str(r.tbl), name: str(r.name), columns: [], refDatabase: str(r.ref_db), refTable: str(r.ref_tbl),
        refColumns: [], onDelete: rule(r.on_delete), onUpdate: rule(r.on_update),
      };
      map.set(key, fk);
    }
    fk.columns.push(str(r.col));
    fk.refColumns.push(str(r.ref_col));
  }
  return [...map.values()];
}

/** Constraints defined on the table, and constraints on other tables that reference it. */
export async function getRelations(database: string, table: string): Promise<{ outgoing: ForeignKey[]; incoming: IncomingForeignKey[] }> {
  return withConnection(null, async (c) => {
    const [out] = await c.query<RowDataPacket[]>(FK_SQL.replace('%WHERE%', 'k.TABLE_SCHEMA = ? AND k.TABLE_NAME = ?'), [database, table]);
    const [inc] = await c.query<RowDataPacket[]>(
      FK_SQL.replace('%WHERE%', 'k.REFERENCED_TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME = ?'),
      [database, table],
    );
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const outgoing = group(out).map(({ database: _d, table: _t, ...fk }) => fk);
    return { outgoing, incoming: group(inc) };
  });
}

/** Columns of a table that could be referenced, with whether an index makes them usable. Null if missing. */
export async function getRelationTarget(database: string, table: string): Promise<RelationTarget | null> {
  return withConnection(null, async (c) => {
    const [[t]] = await c.query<RowDataPacket[]>(
      'SELECT ENGINE AS engine, TABLE_TYPE AS type FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
      [database, table],
    );
    if (!t) return null;
    const [cols] = await c.query<RowDataPacket[]>(
      'SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
      [database, table],
    );
    const [idx] = await c.query<RowDataPacket[]>(
      'SELECT COLUMN_NAME AS col, NON_UNIQUE AS nu, SEQ_IN_INDEX AS seq, INDEX_NAME AS idx FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
      [database, table],
    );
    const first = new Set(idx.filter((r) => Number(r.seq) === 1).map((r) => str(r.col)));
    const unique = new Set(idx.filter((r) => Number(r.nu) === 0).map((r) => str(r.col)));
    const primary = new Set(idx.filter((r) => str(r.idx) === 'PRIMARY').map((r) => str(r.col)));
    return {
      engine: t.engine == null ? null : str(t.engine),
      columns: cols.map((r) => ({
        name: str(r.name),
        columnType: str(r.type),
        nullable: str(r.nullable) === 'YES',
        indexed: first.has(str(r.name)),
        unique: unique.has(str(r.name)),
        primary: primary.has(str(r.name)),
      })),
    };
  });
}
