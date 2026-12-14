import { decodeParam } from '@/lib/params';
import { getDesignerModel } from '@/lib/explorer/designer';
import type { QbModel } from '@/lib/query-builder/build';
import { Page } from '@/components/pma/panel';
import { QueryBuilder } from '@/components/database/query-builder';

export default async function DatabaseQueryPage({ params }: PageProps<'/db/[database]/query'>) {
  const database = decodeParam((await params).database);
  const d = await getDesignerModel(database);
  const model: QbModel = {
    database,
    tables: d.tables.map((t) => ({ name: t.name, view: t.view, columns: t.columns.map((c) => c.name) })),
    relations: d.relations.map(({ table, columns, refDatabase, refTable, refColumns }) => ({ table, columns, refDatabase, refTable, refColumns })),
  };
  return (
    <Page className="max-w-none">
      <h2 className="text-base font-medium">
        Multi-table query on database <span className="font-mono">{database}</span>
      </h2>
      <QueryBuilder key={database} model={model} />
    </Page>
  );
}
