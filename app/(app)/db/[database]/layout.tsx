import { notFound } from 'next/navigation';
import { listDatabases } from '@/lib/db/connection';
import { decodeParam } from '@/lib/params';

export default async function DbLayout({ children, params }: LayoutProps<'/db/[database]'>) {
  const database = decodeParam((await params).database);
  if (!(await listDatabases()).includes(database)) notFound();
  return children;
}
