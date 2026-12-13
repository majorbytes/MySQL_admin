import { getPrivilegeCatalog } from '@/lib/server/users';
import { Notice, Page, PageTitle } from '@/components/pma/panel';
import { AddUserForm } from '@/components/server/users/add-user-form';

export default async function NewUserPage() {
  const catalog = await getPrivilegeCatalog();
  return (
    <Page>
      <PageTitle>Add user account</PageTitle>
      {catalog ? (
        <AddUserForm catalog={catalog} />
      ) : (
        <Notice>You don&apos;t have the privileges to read the <code>mysql.*</code> grant tables, so accounts can&apos;t be added here.</Notice>
      )}
    </Page>
  );
}
