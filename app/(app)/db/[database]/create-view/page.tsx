import { decodeParam } from '@/lib/params';
import { listTables } from '@/lib/explorer/metadata';
import { getViewDefinition } from '@/lib/explorer/programs';
import { Notice, Page } from '@/components/pma/panel';
import { ViewForm } from '@/components/database/view-form';

export default async function CreateViewPage({ params, searchParams }: PageProps<'/db/[database]/create-view'>) {
  const database = decodeParam((await params).database);
  const sp = await searchParams;
  const edit = typeof sp.edit === 'string' && sp.edit ? sp.edit : undefined;
  const tables = await listTables(database);
  const schema = Object.fromEntries(tables.map((t) => [t.name, [] as string[]]));
  if (edit) {
    const initial = await getViewDefinition(database, edit);
    if (!initial) {
      return (
        <Page>
          <Notice>The view <code>{edit}</code> doesn&apos;t exist.</Notice>
        </Page>
      );
    }
    return (
      <Page>
        <ViewForm key={edit} database={database} edit={edit} initial={initial} schema={schema} />
      </Page>
    );
  }
  return (
    <Page>
      <ViewForm key="new" database={database} schema={schema} />
    </Page>
  );
}
