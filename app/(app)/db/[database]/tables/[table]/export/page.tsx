import { loadTablePage } from '@/lib/explorer/table-page';
import { RowsQuerySchema } from '@/lib/explorer/types';
import { TableExportPanel } from '@/components/transfer/table-export-panel';
import { Page, PageTitle } from '@/components/pma/panel';

export default async function TableExportPage({ params, searchParams }: PageProps<'/db/[database]/tables/[table]/export'>) {
  const { database, structure } = await loadTablePage(params);
  const sp = await searchParams;
  const parsed = RowsQuerySchema.safeParse({ filters: typeof sp.filters === 'string' ? sp.filters : undefined });
  return (
    <Page>
      <PageTitle>Exporting rows from &quot;{structure.table.name}&quot; table</PageTitle>
      <TableExportPanel
        key={structure.table.name}
        database={database}
        table={structure.table.name}
        isView={structure.table.kind !== 'table'}
        filters={parsed.success ? parsed.data.filters : []}
      />
    </Page>
  );
}
