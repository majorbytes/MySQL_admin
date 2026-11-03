import { listTables } from '@/lib/explorer/metadata';
import { decodeParam } from '@/lib/params';
import { QueryRunner } from '@/components/query/query-runner';

export default async function SqlPage({ params }: PageProps<'/db/[database]/sql'>) {
  const database = decodeParam((await params).database);
  const tables = await listTables(database);
  // Table names for autocompletion (columns are added on the per-table SQL tab)
  const schema = Object.fromEntries(tables.map((t) => [t.name, [] as string[]]));

  return (
    <div className="flex h-full min-w-0 flex-col gap-4 p-4">
      <h1 className="text-xl font-semibold">
        SQL <span className="font-mono text-muted-foreground">· {database}</span>
      </h1>
      <QueryRunner database={database} draftKey={`db:${database}`} schema={schema} />
    </div>
  );
}
