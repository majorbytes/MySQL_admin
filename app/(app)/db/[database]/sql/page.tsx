import { listTables } from '@/lib/explorer/metadata';
import { decodeParam } from '@/lib/params';
import { QueryRunner } from '@/components/query/query-runner';
import { Page } from '@/components/pma/panel';

export default async function DatabaseSqlPage({ params, searchParams }: PageProps<'/db/[database]/sql'>) {
  const database = decodeParam((await params).database);
  const sp = await searchParams;
  // ?sql= from Database › Query or Search ("Edit in SQL tab"); &run=1 runs it straight away
  const given = typeof sp.sql === 'string' && sp.sql.length <= 100_000 ? sp.sql : null;
  const tables = await listTables(database);
  // Table names for autocompletion (columns are added on the per-table SQL tab)
  const schema = Object.fromEntries(tables.map((t) => [t.name, [] as string[]]));

  return (
    <Page className="min-h-full">
      <h2 className="text-base font-medium">
        Run SQL query/queries on database <span className="font-mono">{database}</span>:
      </h2>
      <QueryRunner
        key={`${database}:${given ?? ''}`}
        database={database}
        draftKey={`db:${database}`}
        initialSql={given ?? ''}
        preferInitial={!!given}
        autoRun={!!given && sp.run === '1'}
        schema={schema}
      />
    </Page>
  );
}
