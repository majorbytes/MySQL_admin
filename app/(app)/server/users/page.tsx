import { listUserAccounts } from '@/lib/server/info';
import { getCurrentAccount } from '@/lib/server/users';
import { Notice, Page } from '@/components/pma/panel';
import { UsersOverview } from '@/components/server/users/users-overview';

export default async function UsersPage() {
  const [users, me] = await Promise.all([listUserAccounts(), getCurrentAccount()]);
  return (
    <Page>
      {users === null ? (
        <Notice>
          You don&apos;t have the privileges to read <code>mysql.user</code>, so user accounts can&apos;t be listed or edited.
        </Notice>
      ) : (
        <UsersOverview users={users} me={me} />
      )}
    </Page>
  );
}
