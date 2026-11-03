import 'server-only';
import { getTableStructure, listTables } from '@/lib/explorer/metadata';
import type { ColumnInfo, TableSummary } from '@/lib/explorer/types';

export type ImportColumns = Record<string, Pick<ColumnInfo, 'name' | 'columnType' | 'generationExpression' | 'extra'>[]>;

/** Tables plus per-table column lists (for CSV mapping) that the Import panel needs. */
export async function getImportContext(database: string): Promise<{ tables: TableSummary[]; columns: ImportColumns }> {
  const tables = await listTables(database);
  const columns: ImportColumns = {};
  const base = tables.filter((t) => t.kind === 'table');
  const structures = await Promise.all(base.map((t) => getTableStructure(database, t.name)));
  structures.forEach((s, i) => {
    if (s) {
      columns[base[i].name] = s.columns.map(({ name, columnType, generationExpression, extra }) => ({ name, columnType, generationExpression, extra }));
    }
  });
  return { tables, columns };
}
