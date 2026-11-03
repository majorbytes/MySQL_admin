import { listTables } from '@/lib/explorer/metadata';
import { decodeParam } from '@/lib/params';
import { ExportPanel } from '@/components/transfer/export-panel';
import { Page, PageTitle } from '@/components/pma/panel';

export default async function DatabaseExportPage({ params, searchParams }: PageProps<'/db/[database]/export'>) {
  const database = decodeParam((await params).database);
  const sp = await searchParams;
  let initial: string[] | undefined;
  try {
    const v = typeof sp.tables === 'string' ? JSON.parse(sp.tables) : undefined;
    if (Array.isArray(v)) initial = v.filter((x): x is string => typeof x === 'string');
  } catch {
    // ignore a malformed preselection
  }
  const tables = await listTables(database);
  return (
    <Page className="max-w-5xl">
      <PageTitle>Exporting tables from &quot;{database}&quot; database</PageTitle>
      <ExportPanel key={`${database}:${tables.map((t) => t.name).join('\u0000')}`} database={database} tables={tables} initialSelected={initial} />
    </Page>
  );
}
