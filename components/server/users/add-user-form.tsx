'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Database, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { createUserAction } from '@/app/actions/users';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel } from '@/components/pma/panel';
import { HelpTip } from '@/components/help/help-tip';
import { usersEditHref, type PrivilegeCatalog } from '@/lib/server/users-shared';
import { FormRow, HostField, PasswordFields, emptyPassword, passwordProblem, type PasswordState } from './account-fields';
import { PrivilegeGrid, type PrivState } from './privilege-grid';
import { useAccountAction } from './use-account-action';

type DbOption = 'none' | 'create' | 'wildcard';

export function AddUserForm({ catalog }: { catalog: PrivilegeCatalog }) {
  const [user, setUser] = useState('');
  const [host, setHost] = useState('%');
  const [pw, setPw] = useState<PasswordState>(emptyPassword);
  const [db, setDb] = useState<DbOption>('none');
  const [priv, setPriv] = useState<PrivState>({ privs: [], grantOption: false });
  const [problem, setProblem] = useState<string | null>(null);
  const [created, setCreated] = useState<{ user: string; host: string } | null>(null);
  const act = useAccountAction();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = !user.trim() ? 'Enter a user name.' : !host.trim() ? 'Enter a host name (% for any host).' : passwordProblem(pw);
    setProblem(p);
    if (p) return;
    const input = {
      user,
      host,
      password: pw.none ? null : pw.password,
      global: priv.privs,
      globalGrantOption: priv.grantOption,
      database: db,
    };
    act.prepare({
      title: `Add user account '${user}'@'${host}'`,
      description: pw.none ? (
        <span className="text-destructive">This account has no password: anyone who can reach the server from {host === '%' ? 'any host' : host} can log in as it.</span>
      ) : undefined,
      confirmLabel: 'Add user account',
      run: (dryRun) => createUserAction(input, dryRun),
      success: <>You have added a new user.</>,
      onDone: () => {
        setCreated({ user, host });
        setUser('');
        setPw(emptyPassword);
        setPriv({ privs: [], grantOption: false });
        setDb('none');
      },
    });
  };

  const radio = 'h-4 w-4 accent-[var(--color-primary)]';

  return (
    <>
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {act.banner}
      {created && (
        <p className="text-sm">
          <Link className="pma-link" href={usersEditHref(created)}>
            Edit privileges of &apos;{created.user}&apos;@&apos;{created.host}&apos;
          </Link>{' '}
          · <Link className="pma-link" href="/server/users">Back to User accounts overview</Link>
        </p>
      )}

      <Panel title="Login information" icon={<KeyRound className="h-4 w-4" aria-hidden />} className="max-w-3xl" bodyClassName="space-y-2.5">
        <FormRow label="User name" htmlFor="nu-user">
          <Input
            id="nu-user"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            className="h-8 w-64"
            autoComplete="off"
            spellCheck={false}
            maxLength={80}
            required
          />
        </FormRow>
        <FormRow
          label={
            <span className="inline-flex items-center gap-1">
              Host name
              <HelpTip label="Host name" href="/help/user-accounts#adding-a-user-account">
                Where the user may connect from. <code>%</code> = any host, <code>localhost</code> = only on the database
                server itself. Wildcards and IPs work too, e.g. <code>10.0.0.%</code>. In Docker, an app container usually
                connects from a <code>172.x</code> address, not localhost.
              </HelpTip>
            </span>
          }
          htmlFor="nu-host"
        >
          <HostField id="nu-host" value={host} onChange={setHost} />
        </FormRow>
        <PasswordFields value={pw} onChange={setPw} idPrefix="nu" />
      </Panel>

      <Panel title="Database for user account" icon={<Database className="h-4 w-4" aria-hidden />} className="max-w-3xl" bodyClassName="space-y-1.5">
        {(
          [
            ['none', 'None'],
            ['create', <>Create database with same name and grant all privileges{user && <> (<code>{user}</code>)</>}.</>],
            ['wildcard', <>Grant all privileges on wildcard name (<code>{user || 'username'}\_%</code>).</>],
          ] as [DbOption, React.ReactNode][]
        ).map(([v, label]) => (
          <label key={v} className="flex items-center gap-2 text-[13px]">
            <input type="radio" name="nu-db" className={radio} checked={db === v} onChange={() => setDb(v)} />
            <span>{label}</span>
          </label>
        ))}
      </Panel>

      <Panel title="Global privileges" icon={<ShieldCheck className="h-4 w-4" aria-hidden />}>
        <PrivilegeGrid
          available={catalog.global}
          value={priv}
          onChange={setPriv}
          note={
            <span className="text-xs text-muted-foreground">
              Global privileges apply to every database. For an application account, leave these empty and grant on one
              database instead.
            </span>
          }
        />
      </Panel>

      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
      <div className="flex justify-end gap-2">
        <Button asChild variant="outline">
          <Link href="/server/users">Cancel</Link>
        </Button>
        <Button type="submit" disabled={act.preparing}>
          {act.preparing && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
          Go
        </Button>
      </div>
    </form>
    {act.dialog}
    </>
  );
}
