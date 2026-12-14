import { listVariables } from '@/lib/server/variables';
import { Page, PageTitle } from '@/components/pma/panel';
import { VariablesEditor } from '@/components/server/variables-editor';

export default async function VariablesPage() {
  const { rows, canSet, persist } = await listVariables();
  return (
    <Page>
      <PageTitle>Server variables and settings</PageTitle>
      <VariablesEditor rows={rows} canSet={canSet} persistAvailable={persist} />
    </Page>
  );
}
