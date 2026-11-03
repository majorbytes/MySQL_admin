import { notFound } from 'next/navigation';
import { getStructureCached } from '@/lib/explorer/cached';
import { decodeParam } from '@/lib/params';
import { RecordRecent } from '@/components/shell/record-recent';

export default async function TableLayout({ children, params }: LayoutProps<'/db/[database]/tables/[table]'>) {
  const p = await params;
  const database = decodeParam(p.database);
  const structure = await getStructureCached(database, decodeParam(p.table));
  if (!structure) notFound();
  return (
    <>
      <RecordRecent database={database} table={structure.table.name} />
      {children}
    </>
  );
}
