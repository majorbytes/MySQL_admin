import Link from 'next/link';
import { Pencil } from 'lucide-react';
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
        <>
          {(sp.view === 'created' || sp.view === 'saved') && (
            <SuccessMessage message={<>View <span className="font-mono">{structure.table.name}</span> has been {sp.view}.</>} />
          )}
          <p className="text-sm">
            <Link className="pma-link inline-flex items-center gap-1" href={`/db/${encodeURIComponent(database)}/create-view?edit=${encodeURIComponent(structure.table.name)}`}>
              <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit view
            </Link>
          </p>
          <StructureView structure={structure} />
        </>
      )}
    </Page>
  );
}
