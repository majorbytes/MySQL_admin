import { decodeParam } from '@/lib/params';
import { listCollations, listDatabaseStats } from '@/lib/server/info';
import { Page } from '@/components/pma/panel';
import { DatabaseOperations } from '@/components/database/database-operations';

export default async function DatabaseOperationsPage({ params, searchParams }: PageProps<'/db/[database]/operations'>) {
  const database = decodeParam((await params).database);
  const sp = await searchParams;
  const [stats, collations] = await Promise.all([listDatabaseStats(), listCollations()]);
  const current = stats.find((d) => d.name === database);
  return (
    <Page className="max-w-4xl">
      <DatabaseOperations
        key={database}
        database={database}
        collation={current?.collation ?? ''}
        collations={collations}
        renamedFrom={typeof sp.renamedFrom === 'string' ? sp.renamedFrom : undefined}
      />
    </Page>
  );
}
