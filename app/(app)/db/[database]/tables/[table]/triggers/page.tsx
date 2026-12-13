import { getDialect } from '@/lib/db/dialect';
import { loadTablePage } from '@/lib/explorer/table-page';
import { listTriggers } from '@/lib/explorer/programs';
import { Notice, Page } from '@/components/pma/panel';
import { TriggersPanel } from '@/components/programs/triggers';

export default async function TableTriggersPage({ params }: PageProps<'/db/[database]/tables/[table]/triggers'>) {
  const { database, structure } = await loadTablePage(params);
  const table = structure.table.name;
  if (structure.table.kind !== 'table') {
    return (
      <Page>
        <Notice>Views can&apos;t have triggers.</Notice>
      </Page>
    );
  }
  const [triggers, dialect] = await Promise.all([listTriggers(database, table), getDialect()]);
  return (
    <Page>
      <TriggersPanel key={table} database={database} triggers={triggers} tables={[table]} dialect={dialect} fixedTable={table} />
    </Page>
  );
}
