import { decodeParam } from '@/lib/params';
import { getDialect } from '@/lib/db/dialect';
import { listRoutines } from '@/lib/explorer/programs';
import { Page } from '@/components/pma/panel';
import { RoutinesPanel } from '@/components/programs/routines';

export default async function RoutinesPage({ params }: PageProps<'/db/[database]/routines'>) {
  const database = decodeParam((await params).database);
  const [routines, dialect] = await Promise.all([listRoutines(database), getDialect()]);
  return (
    <Page>
      <RoutinesPanel key={database} database={database} routines={routines} dialect={dialect} />
    </Page>
  );
}
