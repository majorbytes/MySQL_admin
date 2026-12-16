import { decodeParam } from '@/lib/params';
import { getImportContext } from '@/lib/transfer/import-context';
import { ImportPanel } from '@/components/transfer/import-panel';
import { Page, PageTitle } from '@/components/pma/panel';

export default async function DatabaseImportPage({ params, searchParams }: PageProps<'/db/[database]/import'>) {
  const database = decodeParam((await params).database);
  const sp = await searchParams;
  const { tables, columns } = await getImportContext(database);
  return (
    <Page className="max-w-7xl">
      <PageTitle>Importing into the database &quot;{database}&quot;</PageTitle>
      <ImportPanel key={database} database={database} tables={tables} columns={columns} initialTable={typeof sp.table === 'string' ? sp.table : undefined} />
    </Page>
  );
}
