import { Lock, LockOpen, UserRound } from 'lucide-react';
import { listUserAccounts } from '@/lib/server/info';
import { Notice, Page, PageTitle } from '@/components/pma/panel';

export default async function UsersPage() {
  const users = await listUserAccounts();
  return (
    <Page>
      <PageTitle>User accounts overview</PageTitle>
      {users === null ? (
        <Notice>
          You don&apos;t have the privileges to read <code>mysql.user</code>, so user accounts can&apos;t be listed.
        </Notice>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="pma-table min-w-0">
              <thead>
                <tr>
                  <th>User name</th>
                  <th>Host name</th>
                  <th>Password</th>
                  <th>Global privileges</th>
                  <th>Grant</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={`${u.user}@${u.host}`}>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <UserRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                        {u.user || <span className="italic text-muted-foreground">Any</span>}
                      </span>
                    </td>
                    <td className="font-mono text-xs">{u.host}</td>
                    <td>{u.hasPassword ? 'Yes' : <span className="text-destructive">No</span>}</td>
                    <td className="max-w-[32rem] font-mono text-xs">{u.privileges}</td>
                    <td>{u.grant ? 'Yes' : 'No'}</td>
                    <td className="whitespace-nowrap">
                      {u.locked ? (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400"><Lock className="h-3.5 w-3.5" aria-hidden /> Locked</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-muted-foreground"><LockOpen className="h-3.5 w-3.5" aria-hidden /> Active</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-muted-foreground">
            Read-only for now: adding accounts and editing privileges is the next module. Until then, use the SQL tab
            (<code>CREATE USER</code>, <code>GRANT</code>).
          </p>
        </>
      )}
    </Page>
  );
}
