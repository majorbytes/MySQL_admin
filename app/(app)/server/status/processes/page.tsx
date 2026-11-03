import { listProcesses } from '@/lib/server/info';
import { Page } from '@/components/pma/panel';
import { StatusSubnav } from '@/components/server/status-subnav';
import { ProcessList } from '@/components/server/process-list';

export const dynamic = 'force-dynamic';

export default async function ProcessesPage() {
  const { processes, ownId } = await listProcesses();
  return (
    <Page>
      <StatusSubnav />
      <ProcessList processes={processes} ownId={ownId} />
    </Page>
  );
}
