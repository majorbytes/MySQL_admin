import { decodeParam } from '@/lib/params';
import { getDialect } from '@/lib/db/dialect';
import { listTables } from '@/lib/explorer/metadata';
import { listTriggers } from '@/lib/explorer/programs';
import { Page } from '@/components/pma/panel';
import { TriggersPanel } from '@/components/programs/triggers';

export default async function TriggersPage({ params }: PageProps<'/db/[database]/triggers'>) {
  const database = decodeParam((await params).database);
  const [triggers, tables, dialect] = await Promise.all([listTriggers(database), listTables(database), getDialect()]);
  return (
    <Page>
      <TriggersPanel
        key={database}
        database={database}
        triggers={triggers}
        tables={tables.filter((t) => t.kind === 'table').map((t) => t.name)}
        dialect={dialect}
      />
    </Page>
  );
}
