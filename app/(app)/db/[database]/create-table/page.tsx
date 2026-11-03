import { decodeParam } from '@/lib/params';
import { listCollations, listEngines } from '@/lib/server/info';
import { Page } from '@/components/pma/panel';
import { CreateTableForm } from '@/components/database/create-table-form';

export default async function CreateTablePage({ params, searchParams }: PageProps<'/db/[database]/create-table'>) {
  const database = decodeParam((await params).database);
  const sp = await searchParams;
  const [collations, engines] = await Promise.all([listCollations(), listEngines()]);
  const n = Math.min(100, Math.max(1, Number(sp.columns) || 4));
  return (
    <Page>
      <CreateTableForm
        key={database}
        database={database}
        initialName={typeof sp.name === 'string' ? sp.name : ''}
        initialColumns={n}
        collations={collations}
        engines={engines}
      />
    </Page>
  );
}
