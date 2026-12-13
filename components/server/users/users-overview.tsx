'use client';
import Link from 'next/link';
import { useState } from 'react';
import { CornerLeftUp, Loader2, Lock, LockOpen, Pencil, Trash2, UserPlus, UserRound } from 'lucide-react';
import { dropUsersAction, setLockedAction } from '@/app/actions/users';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Panel } from '@/components/pma/panel';
import { HelpTip } from '@/components/help/help-tip';
import type { UserAccount } from '@/lib/server/info';
import { accountLabel, usersEditHref, type AccountRef } from '@/lib/server/users-shared';
import { useAccountAction } from './use-account-action';

const key = (a: AccountRef) => `${a.user}@${a.host}`;

export function UsersOverview({ users, me }: { users: UserAccount[]; me: AccountRef }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dropDbs, setDropDbs] = useState(false);
  const act = useAccountAction();
  const isMe = (u: AccountRef) => u.user === me.user && u.host.toLowerCase() === me.host.toLowerCase();
  const selectable = users.filter((u) => !isMe(u));
  const chosen = users.filter((u) => selected.has(key(u)));
  const allChecked = selectable.length > 0 && chosen.length === selectable.length;
  const reset = () => setSelected(new Set());

  const lock = (accounts: AccountRef[], locked: boolean) =>
    act.prepare({
      title: `${locked ? 'Lock' : 'Unlock'} ${accounts.length === 1 ? accountLabel(accounts[0]) : `${accounts.length} accounts`}`,
      description: locked
        ? 'A locked account can no longer log in. Sessions that are already connected keep running.'
        : 'The account can log in again.',
      confirmLabel: locked ? 'Lock' : 'Unlock',
      destructive: locked,
      run: (dryRun) => setLockedAction({ accounts, locked }, dryRun),
      success: `${accounts.length === 1 ? 'The account has' : `${accounts.length} accounts have`} been ${locked ? 'locked' : 'unlocked'}.`,
      onDone: reset,
    });

  const remove = () =>
    act.prepare({
      title: `Remove ${chosen.length === 1 ? accountLabel(chosen[0]) : `${chosen.length} user accounts`}?`,
      description: (
        <>
          The selected accounts and all their privileges are deleted.
          {dropDbs && <> The databases with the same names as the users are <strong>dropped with all their data</strong>.</>}
        </>
      ),
      confirmLabel: 'Remove',
      destructive: true,
      run: (dryRun) => dropUsersAction({ accounts: chosen, dropDatabases: dropDbs }, dryRun),
      success: `${chosen.length === 1 ? 'The selected user has' : `${chosen.length} users have`} been deleted successfully.`,
      onDone: () => {
        reset();
        setDropDbs(false);
      },
    });

  const link = 'inline-flex items-center gap-1 text-link hover:underline disabled:pointer-events-none disabled:text-muted-foreground disabled:no-underline';

  return (
    <div className="flex flex-col gap-4">
      {act.banner}
      <Panel title="User accounts overview" bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="pma-table min-w-0">
            <thead>
              <tr>
                <th className="w-8">
                  <Checkbox
                    checked={allChecked}
                    onCheckedChange={(v) => setSelected(v === true ? new Set(selectable.map(key)) : new Set())}
                    aria-label="Check all accounts"
                  />
                </th>
                <th>User name</th>
                <th>Host name</th>
                <th>Password</th>
                <th>Global privileges</th>
                <th>Grant</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const mine = isMe(u);
                const marked = selected.has(key(u));
                return (
                  <tr key={key(u)} data-marked={marked}>
                    <td>
                      <Checkbox
                        checked={marked}
                        disabled={mine}
                        title={mine ? "You can't remove the account you're logged in with" : undefined}
                        onCheckedChange={(v) =>
                          setSelected((s) => {
                            const n = new Set(s);
                            if (v === true) n.add(key(u));
                            else n.delete(key(u));
                            return n;
                          })
                        }
                        aria-label={`Select ${accountLabel(u)}`}
                      />
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <UserRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                        {u.user || <span className="italic text-muted-foreground">Any</span>}
                        {mine && <span className="rounded bg-muted px-1.5 text-[10px] uppercase text-muted-foreground">you</span>}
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
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <Link href={usersEditHref(u)} className={link} aria-label={`Edit privileges of ${accountLabel(u)}`}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit privileges
                        </Link>
                        <button
                          type="button"
                          className={link}
                          disabled={mine && !u.locked}
                          onClick={() => lock([u], !u.locked)}
                          aria-label={`${u.locked ? 'Unlock' : 'Lock'} ${accountLabel(u)}`}
                        >
                          {u.locked ? <LockOpen className="h-3.5 w-3.5" aria-hidden /> : <Lock className="h-3.5 w-3.5" aria-hidden />}
                          {u.locked ? 'Unlock' : 'Lock'}
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3 py-2 text-[13px]">
          <CornerLeftUp className="h-4 w-4 text-muted-foreground" aria-hidden />
          <label className="flex items-center gap-1.5">
            <Checkbox
              checked={allChecked ? true : chosen.length ? 'indeterminate' : false}
              onCheckedChange={(v) => setSelected(v === true ? new Set(selectable.map(key)) : new Set())}
            />
            Check all
          </label>
          <span className="italic text-muted-foreground">With selected:</span>
          <button type="button" className={link} disabled={!chosen.length || act.preparing} onClick={() => lock(chosen, true)}>
            <Lock className="h-3.5 w-3.5" aria-hidden /> Lock
          </button>
          <button type="button" className={link} disabled={!chosen.length || act.preparing} onClick={() => lock(chosen, false)}>
            <LockOpen className="h-3.5 w-3.5" aria-hidden /> Unlock
          </button>
          {chosen.length > 0 && <span className="text-muted-foreground">({chosen.length} selected)</span>}
        </div>
      </Panel>

      <Panel title="New" icon={<UserPlus className="h-4 w-4" aria-hidden />} className="max-w-3xl">
        <Link href="/server/users/new" className="pma-link inline-flex items-center gap-1.5 text-sm">
          <UserPlus className="h-4 w-4" aria-hidden /> Add user account
        </Link>
      </Panel>

      <Panel
        title="Remove selected user accounts"
        icon={<Trash2 className="h-4 w-4" aria-hidden />}
        className="max-w-3xl"
        footer={
          <div className="flex w-full justify-end">
            <Button size="sm" variant="destructive" disabled={!chosen.length || act.preparing} onClick={remove}>
              {act.preparing && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
              Go
            </Button>
          </div>
        }
      >
        <p className="mb-2 text-[13px] text-muted-foreground">
          (Revoke all active privileges from the users and delete them afterwards.){' '}
          {chosen.length ? `${chosen.length} account(s) selected above.` : 'Tick accounts in the table above first.'}
        </p>
        <div className="flex items-center gap-2 text-[13px]">
          <label className="flex items-center gap-2">
            <Checkbox checked={dropDbs} onCheckedChange={(v) => setDropDbs(v === true)} aria-label="Drop the databases that have the same names as the users" />
            Drop the databases that have the same names as the users.
          </label>
          <HelpTip label="Drop databases with the same names" href="/help/user-accounts#removing-accounts">
            For accounts made with &quot;Create database with same name&quot;: removes the account and its database in one go.
            Only databases that exist and aren&apos;t system schemas are dropped, and you see each DROP DATABASE before it runs.
          </HelpTip>
        </div>
      </Panel>
      {act.dialog}
    </div>
  );
}
