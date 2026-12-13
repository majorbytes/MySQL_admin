import 'server-only';
import type { RowDataPacket } from 'mysql2/promise';
import { withConnection } from '@/lib/db/connection';
import type { ColumnInfo, ColumnKey, IndexInfo, TableKind, TableStructure, TableSummary } from './types';

const num = (v: unknown): number | null => (v == null ? null : Number(v));
const str = (v: unknown): string | null => (v == null ? null : String(v));
const kindOf = (t: string): TableKind =>
  t === 'VIEW' ? 'view' : t === 'SYSTEM VIEW' ? 'system_view' : 'table';

const TABLES_SQL = `
  SELECT TABLE_NAME AS name, TABLE_TYPE AS type, ENGINE AS engine, TABLE_ROWS AS rowEstimate,
         DATA_LENGTH AS dataBytes, INDEX_LENGTH AS indexBytes, DATA_FREE AS dataFree, AUTO_INCREMENT AS autoIncrement,
         TABLE_COLLATION AS collation, TABLE_COMMENT AS comment,
         CREATE_TIME AS createdAt, UPDATE_TIME AS updatedAt
  FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = ?`;

const COLUMNS_SQL = `
  SELECT COLUMN_NAME AS name, ORDINAL_POSITION AS position, DATA_TYPE AS dataType,
         COLUMN_TYPE AS columnType, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS defaultValue,
         COLUMN_KEY AS colKey, EXTRA AS extra, COLUMN_COMMENT AS comment, COLLATION_NAME AS collation,
         CHARACTER_MAXIMUM_LENGTH AS charMaxLength, GENERATION_EXPRESSION AS generationExpression
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
  ORDER BY ORDINAL_POSITION`;

const INDEXES_SQL = `
  SELECT INDEX_NAME AS name, NON_UNIQUE AS nonUnique, INDEX_TYPE AS type,
         COLUMN_NAME AS col, SUB_PART AS subPart, CARDINALITY AS cardinality, NULLABLE AS nullable,
         COLLATION AS collation, INDEX_COMMENT AS comment, PACKED AS packed
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
  ORDER BY INDEX_NAME = 'PRIMARY' DESC, INDEX_NAME, SEQ_IN_INDEX`;

function mapTable(r: RowDataPacket): TableSummary {
  const kind = kindOf(String(r.type));
  const comment = String(r.comment ?? '');
  return {
    name: String(r.name),
    kind,
    engine: str(r.engine),
    rowEstimate: kind === 'table' ? num(r.rowEstimate) : null,
    dataBytes: num(r.dataBytes),
    indexBytes: num(r.indexBytes),
    dataFree: num(r.dataFree),
    autoIncrement: str(r.autoIncrement),
    collation: str(r.collation),
    comment: kind === 'view' && comment === 'VIEW' ? '' : comment,
    createdAt: str(r.createdAt),
    updatedAt: str(r.updatedAt),
  };
}

export async function listTables(database: string): Promise<TableSummary[]> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>(`${TABLES_SQL} ORDER BY TABLE_NAME`, [database]);
    return rows.map(mapTable);
  });
}

export async function getTableStructure(database: string, table: string): Promise<TableStructure | null> {
  return withConnection(null, async (c) => {
    const [tRows] = await c.query<RowDataPacket[]>(`${TABLES_SQL} AND TABLE_NAME = ?`, [database, table]);
    if (tRows.length === 0) return null;
    const summary = mapTable(tRows[0]);

    const [cRows] = await c.query<RowDataPacket[]>(COLUMNS_SQL, [database, summary.name]);
    const columns: ColumnInfo[] = cRows.map((r) => ({
      name: String(r.name),
      position: Number(r.position),
      dataType: String(r.dataType).toLowerCase(),
      columnType: String(r.columnType),
      nullable: r.nullable === 'YES',
      defaultValue: str(r.defaultValue),
      key: String(r.colKey ?? '') as ColumnKey,
      extra: String(r.extra ?? ''),
      comment: String(r.comment ?? ''),
      collation: str(r.collation),
      charMaxLength: num(r.charMaxLength),
      generationExpression: str(r.generationExpression) || null,
    }));

    // MariaDB stores JSON as LONGTEXT + CHECK (json_valid(col)); report those columns as json
    if (columns.some((col) => col.dataType === 'longtext')) {
      try {
        const [checks] = await c.query<RowDataPacket[]>(
          'SELECT CHECK_CLAUSE AS clause FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = ?',
          [database, summary.name],
        );
        const jsonCols = new Set(checks.map((r) => /^json_valid\(`((?:[^`]|``)+)`\)$/i.exec(String(r.clause).trim())?.[1]?.replace(/``/g, '`')));
        for (const col of columns) if (col.dataType === 'longtext' && jsonCols.has(col.name)) col.dataType = 'json';
      } catch {
        // MySQL's CHECK_CONSTRAINTS has no TABLE_NAME column (and MySQL has a native JSON type anyway)
      }
    }

    const [iRows] = await c.query<RowDataPacket[]>(INDEXES_SQL, [database, summary.name]);
    const byName = new Map<string, IndexInfo>();
    for (const r of iRows) {
      const name = String(r.name);
      let idx = byName.get(name);
      if (!idx) {
        idx = {
          name,
          unique: Number(r.nonUnique) === 0,
          type: String(r.type),
          comment: String(r.comment ?? ''),
          packed: str(r.packed),
          columns: [],
        };
        byName.set(name, idx);
      }
      idx.columns.push({
        name: str(r.col),
        subPart: num(r.subPart),
        cardinality: num(r.cardinality),
        nullable: String(r.nullable ?? '') === 'YES',
        order: str(r.collation) === 'D' ? 'DESC' : str(r.collation) === 'A' ? 'ASC' : null,
      });
    }
    const indexes = [...byName.values()];
    const primaryKey = (byName.get('PRIMARY')?.columns ?? [])
      .map((c) => c.name)
      .filter((n): n is string => !!n);

    return { table: summary, columns, indexes, primaryKey };
  });
}
