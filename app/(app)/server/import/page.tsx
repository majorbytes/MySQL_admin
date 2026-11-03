import { listDatabases } from '@/lib/db/connection';
import { SYSTEM_SCHEMAS } from '@/lib/db/types';
import { getImportContext } from '@/lib/transfer/import-context';
import { Notice, Page, PageTitle } from '@/components/pma/panel';
import { DatabaseChooser } from '@/components/server/database-chooser';
import { ImportPanel } from '@/components/transfer/import-panel';

export default async function ServerImportPage({ searchParams }: PageProps<'/server/import'>) {
  const sp = await searchParams;
  const all = (await listDatabases()).filter((d) => !SYSTEM_SCHEMAS.has(d.toLowerCase()));
  const db = typeof sp.db === 'string' && all.includes(sp.db) ? sp.db : null;
  const ctx = db ? await getImportContext(db) : null;

  return (
    <Page>
      <PageTitle>Importing into the current server</PageTitle>
      <DatabaseChooser databases={all} value={db} />
      {db && ctx ? (
        <ImportPanel key={db} database={db} tables={ctx.tables} columns={ctx.columns} />
      ) : (
        <Notice>
          SQL files run inside one database (a <code>USE</code> in the file can switch it). Choose the target database
          above, or create one on the Databases tab first.
        </Notice>
      )}
    </Page>
  );
}
