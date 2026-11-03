import { getGlobal } from '@/lib/server/info';
import { Page } from '@/components/pma/panel';
import { StatusSubnav } from '@/components/server/status-subnav';
import { VariablesTable } from '@/components/server/variables-table';

export const dynamic = 'force-dynamic';

export default async function AllStatusPage() {
  const status = await getGlobal('STATUS');
  return (
    <Page>
      <StatusSubnav />
      <VariablesTable data={status} label="Variable" />
    </Page>
  );
}
