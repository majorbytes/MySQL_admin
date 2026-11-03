import { listTables } from '@/lib/explorer/metadata';
import { decodeParam } from '@/lib/params';
import { Page } from '@/components/pma/panel';
import { DatabaseStructure } from '@/components/database/database-structure';

export default async function DatabaseStructurePage({ params }: PageProps<'/db/[database]'>) {
  const database = decodeParam((await params).database);
  const tables = await listTables(database);
  return (
    <Page>
      <DatabaseStructure key={database} database={database} tables={tables} />
    </Page>
  );
}
