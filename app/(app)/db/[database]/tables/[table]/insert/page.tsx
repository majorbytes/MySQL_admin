import { loadTablePage } from '@/lib/explorer/table-page';
import { InsertRow } from '@/components/rows/insert-row';
import { Notice, Page } from '@/components/pma/panel';

export default async function InsertPage({ params }: PageProps<'/db/[database]/tables/[table]/insert'>) {
  const { database, structure } = await loadTablePage(params);
  return (
    <Page>
      {structure.table.kind === 'table' ? (
        <InsertRow key={structure.table.name} database={database} structure={structure} />
      ) : (
        <Notice>Rows can&apos;t be inserted into a view here.</Notice>
      )}
    </Page>
  );
}
