import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { getTableStructure } from '@/lib/explorer/metadata';
import { formatBytes, formatInt } from '@/lib/explorer/format';
import { decodeParam } from '@/lib/params';
import { DataBrowser } from '@/components/explorer/data-browser';
import { StructureView } from '@/components/explorer/structure-view';
import { QueryRunner } from '@/components/query/query-runner';
import { SchemaEditor } from '@/components/schema/schema-editor';
import { getDialect } from '@/lib/db/dialect';
import { TableTransferButtons } from '@/components/transfer/table-transfer-buttons';

export default async function TablePage({ params }: PageProps<'/db/[database]/tables/[table]'>) {
  const p = await params;
  const database = decodeParam(p.database);
  const structure = await getTableStructure(database, decodeParam(p.table));
  if (!structure) notFound();
  const t = structure.table;
  const dialect = await getDialect();
  const quoted = '`' + t.name.replace(/`/g, '``') + '`';

  return (
    <div key={t.name} className="flex h-full min-w-0 flex-col gap-4 p-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="font-mono text-xl font-semibold">{t.name}</h1>
        <Badge variant="outline">{t.kind === 'table' ? (t.engine ?? 'table') : 'view'}</Badge>
        <dl className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
          {t.rowEstimate != null && (
            <div><dt className="sr-only">Rows</dt><dd>~{formatInt(t.rowEstimate)} rows</dd></div>
          )}
          {t.dataBytes != null && (
            <div><dt className="sr-only">Size</dt><dd>{formatBytes(t.dataBytes + (t.indexBytes ?? 0))}</dd></div>
          )}
          {t.collation && (
            <div><dt className="sr-only">Collation</dt><dd>{t.collation}</dd></div>
          )}
        </dl>
        <Suspense fallback={null}>
          <TableTransferButtons database={database} table={t.name} isView={t.kind !== 'table'} />
        </Suspense>
        {t.comment && <p className="basis-full text-sm text-muted-foreground">{t.comment}</p>}
      </header>

      <Tabs defaultValue="browse" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="self-start">
          <TabsTrigger value="browse">Browse</TabsTrigger>
          <TabsTrigger value="structure">Structure</TabsTrigger>
          <TabsTrigger value="sql">SQL</TabsTrigger>
        </TabsList>
        <TabsContent value="browse" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          <Suspense fallback={null}>
            <DataBrowser database={database} structure={structure} />
          </Suspense>
        </TabsContent>
        <TabsContent value="structure" className="min-h-0 flex-1 overflow-auto">
          {t.kind === 'table' ? (
            <SchemaEditor database={database} structure={structure} dialect={dialect} />
          ) : (
            <StructureView structure={structure} />
          )}
        </TabsContent>
        {/* forceMount: switching tabs must not unmount (and so cancel) a running query */}
        <TabsContent value="sql" forceMount className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          <QueryRunner
            database={database}
            draftKey={`table:${database}.${t.name}`}
            initialSql={`SELECT * FROM ${quoted} LIMIT 100;`}
            schema={{ [t.name]: structure.columns.map((c) => c.name) }}
            defaultTable={t.name}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
