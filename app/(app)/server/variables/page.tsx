import { getGlobal } from '@/lib/server/info';
import { Page, PageTitle } from '@/components/pma/panel';
import { VariablesTable } from '@/components/server/variables-table';

export default async function VariablesPage() {
  const vars = await getGlobal('VARIABLES');
  return (
    <Page>
      <PageTitle>Server variables and settings</PageTitle>
      <VariablesTable data={vars} label="Variable" />
    </Page>
  );
}
