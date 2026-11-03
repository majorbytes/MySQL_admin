import { loadTablePage } from '@/lib/explorer/table-page';
import { getDialect } from '@/lib/db/dialect';
import { SchemaEditor } from '@/components/schema/schema-editor';
import { StructureView } from '@/components/explorer/structure-view';
import { Page, SuccessMessage } from '@/components/pma/panel';

export default async function StructurePage({ params, searchParams }: PageProps<'/db/[database]/tables/[table]/structure'>) {
  const { database, structure } = await loadTablePage(params);
  const sp = await searchParams;
  const dialect = await getDialect();
  return (
    <Page>
      {sp.created === '1' && <SuccessMessage message={<>Table <span className="font-mono">{structure.table.name}</span> has been created.</>} />}
      {structure.table.kind === 'table' ? (
        <SchemaEditor key={structure.table.name} database={database} structure={structure} dialect={dialect} />
      ) : (
        <StructureView structure={structure} />
      )}
    </Page>
  );
}
