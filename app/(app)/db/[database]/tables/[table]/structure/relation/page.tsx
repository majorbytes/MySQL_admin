import { listDatabases } from '@/lib/db/connection';
import { loadTablePage } from '@/lib/explorer/table-page';
import { getRelations, getRelationTarget } from '@/lib/explorer/relations';
import { Notice, Page } from '@/components/pma/panel';
import { RelationView } from '@/components/schema/relation-view';

export default async function RelationPage({ params, searchParams }: PageProps<'/db/[database]/tables/[table]/structure/relation'>) {
  const { database, structure } = await loadTablePage(params);
  const sp = await searchParams;
  const table = structure.table.name;
  if (structure.table.kind !== 'table') {
    return (
      <Page>
        <Notice>Views can&apos;t have foreign keys.</Notice>
      </Page>
    );
  }
  const [relations, own, databases] = await Promise.all([
    getRelations(database, table),
    getRelationTarget(database, table),
    listDatabases({ includeSystem: false }),
  ]);
  const column = typeof sp.column === 'string' && own?.columns.some((c) => c.name === sp.column) ? sp.column : undefined;
  return (
    <Page>
      <RelationView
        database={database}
        table={table}
        engine={own?.engine ?? null}
        columns={own?.columns ?? []}
        outgoing={relations.outgoing}
        incoming={relations.incoming}
        databases={databases.includes(database) ? databases : [database, ...databases]}
        initialColumn={column}
      />
    </Page>
  );
}
