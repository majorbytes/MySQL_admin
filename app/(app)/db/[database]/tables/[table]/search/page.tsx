import { loadTablePage } from '@/lib/explorer/table-page';
import { TableSearch } from '@/components/explorer/table-search';
import { Page } from '@/components/pma/panel';

export default async function SearchPage({ params }: PageProps<'/db/[database]/tables/[table]/search'>) {
  const { database, structure } = await loadTablePage(params);
  return (
    <Page>
      <TableSearch key={structure.table.name} database={database} structure={structure} />
    </Page>
  );
}
