import { decodeParam } from '@/lib/params';
import { listTables } from '@/lib/explorer/metadata';
import { Page } from '@/components/pma/panel';
import { DatabaseSearch } from '@/components/database/database-search';

export default async function DatabaseSearchPage({ params }: PageProps<'/db/[database]/search'>) {
  const database = decodeParam((await params).database);
  const tables = (await listTables(database)).filter((t) => t.kind !== 'system_view').map((t) => t.name);
  return (
    <Page>
      <DatabaseSearch key={database} database={database} tables={tables} />
    </Page>
  );
}
