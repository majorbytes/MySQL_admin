import 'server-only';
import { notFound } from 'next/navigation';
import { decodeParam } from '@/lib/params';
import { getStructureCached } from './cached';

/** Resolves a table route's params to its live structure (404 if it vanished). */
export async function loadTablePage(params: Promise<{ database: string; table: string }>) {
  const p = await params;
  const database = decodeParam(p.database);
  const structure = await getStructureCached(database, decodeParam(p.table));
  if (!structure) notFound();
  return { database, structure };
}
