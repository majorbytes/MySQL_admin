import Link from 'next/link';
import { getAccountDetails, getCurrentAccount, getPrivilegeCatalog, listDatabaseNames } from '@/lib/server/users';
import { listTables } from '@/lib/explorer/metadata';
import { Notice, Page } from '@/components/pma/panel';
import { EditUser, type EditView } from '@/components/server/users/edit-user';

const VIEWS: EditView[] = ['global', 'database', 'table', 'password', 'login'];
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function EditUserPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const user = one(sp.user);
  const host = one(sp.host);
  const view = (VIEWS as string[]).includes(one(sp.view) ?? '') ? (one(sp.view) as EditView) : 'global';
  const db = one(sp.db) || undefined;
  const table = one(sp.table) || undefined;

  if (user === undefined || !host) {
    return (
      <Page>
        <Notice>No account chosen. <Link className="pma-link" href="/server/users">Back to User accounts overview</Link></Notice>
      </Page>
    );
  }
  const [details, catalog, me, databases] = await Promise.all([
    getAccountDetails({ user, host }),
    getPrivilegeCatalog(),
    getCurrentAccount(),
    listDatabaseNames(),
  ]);
  if (!details || !catalog) {
    return (
      <Page>
        <Notice>
          {catalog ? <>The account <code>&apos;{user}&apos;@&apos;{host}&apos;</code> doesn&apos;t exist (it may have been renamed or removed).</> : <>You don&apos;t have the privileges to read the <code>mysql.*</code> grant tables.</>}{' '}
          <Link className="pma-link" href="/server/users">Back to User accounts overview</Link>
        </Notice>
      </Page>
    );
  }
  const tables =
    view === 'table' && db && !table && databases.includes(db)
      ? (await listTables(db).catch(() => [])).map((t) => t.name)
      : null;
  return (
    <Page>
      <EditUser
        details={details}
        catalog={catalog}
        me={me}
        view={view}
        db={db}
        table={table}
        databases={databases}
        tables={tables}
      />
    </Page>
  );
}
