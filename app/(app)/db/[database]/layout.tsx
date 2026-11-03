import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { listDatabases } from '@/lib/db/connection';
import { listTables } from '@/lib/explorer/metadata';
import { TableSidebar } from '@/components/explorer/table-sidebar';
import { decodeParam } from '@/lib/params';

export default async function DbLayout({ children, params }: LayoutProps<'/db/[database]'>) {
  if (!(await getSession())) redirect('/connect');
  const database = decodeParam((await params).database);
  if (!(await listDatabases()).includes(database)) notFound();
  const tables = await listTables(database);

  return (
    <div className="grid h-dvh grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="min-h-0">
        <TableSidebar database={database} tables={tables} />
      </aside>
      <main className="min-h-0 overflow-hidden">{children}</main>
    </div>
  );
}
