import { loadTablePage } from '@/lib/explorer/table-page';
import { QueryRunner } from '@/components/query/query-runner';
import { Page } from '@/components/pma/panel';
import { quoteId } from '@/lib/schema/ddl';

export default async function TableSqlPage({ params, searchParams }: PageProps<'/db/[database]/tables/[table]/sql'>) {
  const { database, structure } = await loadTablePage(params);
  const sp = await searchParams;
  const fromBrowse = typeof sp.sql === 'string' && sp.sql.length <= 100_000 ? sp.sql : null;
  const t = quoteId(structure.table.name);
  const cols = structure.columns.map((c) => c.name);
  const list = cols.map(quoteId).join(', ');
  const writable = structure.columns.filter((c) => !c.generationExpression);
  const where = structure.primaryKey.length ? structure.primaryKey.map((k) => `${quoteId(k)} = ?`).join(' AND ') : '1';
  const templates = [
    { label: 'SELECT *', sql: `SELECT * FROM ${t} WHERE 1;` },
    { label: 'SELECT', sql: `SELECT ${list} FROM ${t} WHERE 1;` },
    {
      label: 'INSERT',
      sql: `INSERT INTO ${t} (${writable.map((c) => quoteId(c.name)).join(', ')})\nVALUES (${writable.map((c) => `'[value-${c.name}]'`).join(', ')});`,
    },
    { label: 'UPDATE', sql: `UPDATE ${t} SET ${writable.map((c) => `${quoteId(c.name)} = '[value-${c.name}]'`).join(', ')}\nWHERE ${where};` },
    { label: 'DELETE', sql: `DELETE FROM ${t} WHERE ${where};` },
  ];

  return (
    <Page className="min-h-full">
      <h2 className="text-base font-medium">
        Run SQL query/queries on table <span className="font-mono">{database}.{structure.table.name}</span>:
      </h2>
      <QueryRunner
        key={`${database}.${structure.table.name}:${fromBrowse ?? ''}`}
        database={database}
        draftKey={`table:${database}.${structure.table.name}`}
        initialSql={fromBrowse ?? `SELECT * FROM ${t} WHERE 1;`}
        preferInitial={!!fromBrowse}
        schema={{ [structure.table.name]: cols }}
        defaultTable={structure.table.name}
        templates={templates}
        columns={cols}
      />
    </Page>
  );
}
