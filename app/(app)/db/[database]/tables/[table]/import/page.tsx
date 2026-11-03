import { loadTablePage } from '@/lib/explorer/table-page';
import { getImportContext } from '@/lib/transfer/import-context';
import { ImportPanel } from '@/components/transfer/import-panel';
import { Notice, Page, PageTitle } from '@/components/pma/panel';

export default async function TableImportPage({ params }: PageProps<'/db/[database]/tables/[table]/import'>) {
  const { database, structure } = await loadTablePage(params);
  if (structure.table.kind !== 'table') {
    return (
      <Page>
        <Notice>Views can&apos;t be imported into.</Notice>
      </Page>
    );
  }
  const { tables, columns } = await getImportContext(database);
  return (
    <Page className="max-w-5xl">
      <PageTitle>Importing into the table &quot;{structure.table.name}&quot;</PageTitle>
      <ImportPanel key={structure.table.name} database={database} tables={tables} columns={columns} initialTable={structure.table.name} />
    </Page>
  );
}
