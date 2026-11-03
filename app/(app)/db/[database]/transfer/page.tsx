import { getTableStructure, listTables } from '@/lib/explorer/metadata';
import { decodeParam } from '@/lib/params';
import { ExportPanel } from '@/components/transfer/export-panel';
import { ImportPanel } from '@/components/transfer/import-panel';

export default async function TransferPage({ params, searchParams }: PageProps<'/db/[database]/transfer'>) {
  const database = decodeParam((await params).database);
  const sp = await searchParams;
  const initialTable = typeof sp.table === 'string' ? sp.table : undefined;
  const tables = await listTables(database);

  // Column lists for CSV mapping (base tables only)
  const columns: Record<string, { name: string; columnType: string; generationExpression: string | null; extra: string }[]> = {};
  for (const t of tables) {
    if (t.kind !== 'table') continue;
    const s = await getTableStructure(database, t.name);
    if (s) columns[t.name] = s.columns.map(({ name, columnType, generationExpression, extra }) => ({ name, columnType, generationExpression, extra }));
  }

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 p-4">
        <h1 className="text-xl font-semibold">
          Import / Export <span className="font-mono text-muted-foreground">· {database}</span>
        </h1>
        <ImportPanel database={database} tables={tables} columns={columns} initialTable={initialTable} />
        <ExportPanel key={tables.map((t) => t.name).join("\u0000")} database={database} tables={tables} />
      </div>
    </div>
  );
}
