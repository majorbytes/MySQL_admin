import { listDatabases } from '@/lib/db/connection';
import { loadTablePage } from '@/lib/explorer/table-page';
import { listCollations, listEngines } from '@/lib/server/info';
import { Page } from '@/components/pma/panel';
import { TableOperations } from '@/components/explorer/table-operations';

export default async function TableOperationsPage({ params }: PageProps<'/db/[database]/tables/[table]/operations'>) {
  const { database, structure } = await loadTablePage(params);
  const [databases, engines, collations] = await Promise.all([listDatabases(), listEngines(), listCollations()]);
  return (
    <Page className="max-w-4xl">
      <TableOperations
        key={`${database}.${structure.table.name}`}
        database={database}
        table={structure.table}
        databases={databases}
        engines={engines}
        collations={collations}
      />
    </Page>
  );
}
