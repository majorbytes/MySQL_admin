import Link from 'next/link';
import { Database, Download } from 'lucide-react';
import { listDatabaseStats } from '@/lib/server/info';
import { Page, PageTitle } from '@/components/pma/panel';
import { formatBytes } from '@/lib/explorer/format';
import { exportUrl } from '@/lib/transfer/client';
import { SYSTEM_SCHEMAS } from '@/lib/db/types';

export default async function ServerExportPage() {
  const dbs = (await listDatabaseStats()).filter((d) => !SYSTEM_SCHEMAS.has(d.name.toLowerCase()));
  return (
    <Page>
      <PageTitle>Exporting databases from the current server</PageTitle>
      <p className="text-sm text-muted-foreground">
        Quick export: a gzipped SQL dump (structure + data) per database. Use <em>Custom</em> to pick tables and options.
      </p>
      <div className="overflow-x-auto">
        <table className="pma-table min-w-0">
          <thead>
            <tr>
              <th>Database</th>
              <th className="text-right">Tables</th>
              <th className="text-right">Size</th>
              <th>Export</th>
            </tr>
          </thead>
          <tbody>
            {dbs.map((d) => (
              <tr key={d.name}>
                <td>
                  <span className="inline-flex items-center gap-1.5">
                    <Database className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                    {d.name}
                  </span>
                </td>
                <td className="text-right tabular-nums">{d.tables}</td>
                <td className="text-right tabular-nums">{formatBytes(d.dataBytes + d.indexBytes)}</td>
                <td className="whitespace-nowrap">
                  <a href={exportUrl({ database: d.name, format: 'sql', structure: true, data: true, dropTable: true, triggers: true, routines: true, events: true, gzip: true })} download className="pma-link inline-flex items-center gap-1">
                    <Download className="h-3.5 w-3.5" aria-hidden /> Quick (.sql.gz)
                  </a>
                  <span className="mx-2 text-muted-foreground">·</span>
                  <Link href={`/db/${encodeURIComponent(d.name)}/export`} className="pma-link">Custom</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Page>
  );
}
