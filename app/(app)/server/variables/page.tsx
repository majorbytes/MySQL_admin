import { listVariables } from '@/lib/server/variables';
import { Page, PageTitle } from '@/components/pma/panel';
import { VariablesEditor } from '@/components/server/variables-editor';

export default async function VariablesPage({ searchParams }: PageProps<'/server/variables'>) {
  const sp = await searchParams;
  // ?filter= from the Advisor's "Change" links
  const filter = typeof sp.filter === 'string' ? sp.filter.slice(0, 64) : '';
  const { rows, canSet, persist } = await listVariables();
  return (
    <Page>
      <PageTitle>Server variables and settings</PageTitle>
      <VariablesEditor rows={rows} canSet={canSet} persistAvailable={persist} initialFilter={filter} />
    </Page>
  );
}
