import 'server-only';
import type { RowDataPacket } from 'mysql2/promise';
import { withConnection } from '@/lib/db/connection';
import type { DesignerModel } from '@/lib/designer/model';

const str = (v: unknown) => (v == null ? '' : Buffer.isBuffer(v) ? v.toString('utf8') : String(v));

/** Tables, columns and foreign keys of one database, for the Designer. */
export async function getDesignerModel(database: string): Promise<DesignerModel> {
  return withConnection(null, async (c) => {
    const [tables] = await c.query<RowDataPacket[]>(
      "SELECT TABLE_NAME AS name, TABLE_TYPE AS type FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE IN ('BASE TABLE', 'VIEW') ORDER BY TABLE_NAME",
      [database],
    );
    const [cols] = await c.query<RowDataPacket[]>(
      'SELECT TABLE_NAME AS t, COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_KEY AS ckey FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION',
      [database],
    );
    const [fks] = await c.query<RowDataPacket[]>(
      `SELECT k.TABLE_NAME AS t, k.CONSTRAINT_NAME AS name, k.COLUMN_NAME AS col, k.REFERENCED_TABLE_SCHEMA AS ref_db,
              k.REFERENCED_TABLE_NAME AS ref_t, k.REFERENCED_COLUMN_NAME AS ref_col
       FROM information_schema.KEY_COLUMN_USAGE k
       WHERE k.TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL
       ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`,
      [database],
    );
    const fkCols = new Set(fks.map((r) => `${str(r.t)}\u0000${str(r.col)}`));
    const relations = new Map<string, DesignerModel['relations'][number]>();
    for (const r of fks) {
      const key = `${str(r.t)}\u0000${str(r.name)}`;
      let rel = relations.get(key);
      if (!rel) {
        rel = { name: str(r.name), table: str(r.t), columns: [], refDatabase: str(r.ref_db), refTable: str(r.ref_t), refColumns: [] };
        relations.set(key, rel);
      }
      rel.columns.push(str(r.col));
      rel.refColumns.push(str(r.ref_col));
    }
    return {
      database,
      tables: tables.map((t) => ({
        name: str(t.name),
        view: str(t.type) === 'VIEW',
        columns: cols
          .filter((col) => str(col.t) === str(t.name))
          .map((col) => ({
            name: str(col.name),
            type: str(col.type),
            nullable: str(col.nullable) === 'YES',
            pk: str(col.ckey) === 'PRI',
            fk: fkCols.has(`${str(t.name)}\u0000${str(col.name)}`),
          })),
      })),
      relations: [...relations.values()],
    };
  });
}
