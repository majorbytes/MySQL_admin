import { getServerDefaultCollation, listCollations, listDatabaseStats } from '@/lib/server/info';
import { Page, PageTitle } from '@/components/pma/panel';
import { DatabasesManager } from '@/components/server/databases-manager';

export default async function DatabasesPage() {
  const [databases, collations, defaultCollation] = await Promise.all([
    listDatabaseStats(),
    listCollations(),
    getServerDefaultCollation(),
  ]);
  return (
    <Page>
      <PageTitle>Databases</PageTitle>
      <DatabasesManager databases={databases} collations={collations} defaultCollation={defaultCollation} />
    </Page>
  );
}
