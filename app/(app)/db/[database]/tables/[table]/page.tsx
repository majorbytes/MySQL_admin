import { Suspense } from 'react';
import { loadTablePage } from '@/lib/explorer/table-page';
import { DataBrowser } from '@/components/explorer/data-browser';
import { Page } from '@/components/pma/panel';

export default async function BrowsePage({ params }: PageProps<'/db/[database]/tables/[table]'>) {
  const { database, structure } = await loadTablePage(params);
  return (
    <Page className="gap-3">
      <Suspense fallback={null}>
        <DataBrowser key={`${database}.${structure.table.name}`} database={database} structure={structure} />
      </Suspense>
    </Page>
  );
}
