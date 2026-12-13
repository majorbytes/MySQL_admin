'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  ArrowLeft, Database, KeyRound, Loader2, Lock, LockOpen, Pencil, ShieldCheck, Table2, Trash2, UserCog, UserRound, X,
} from 'lucide-react';
import {
  dropUsersAction, renameUserAction, setLockedAction, setPasswordAction, setPrivilegesAction,
} from '@/app/actions/users';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Notice, Panel } from '@/components/pma/panel';
import { HelpTip } from '@/components/help/help-tip';
import { cn } from '@/lib/utils';
import {
  accountLabel, escapeDbPattern, summarize, unescapeDbPattern, usersEditHref,
  type AccountDetails, type AccountRef, type PrivilegeCatalog,
} from '@/lib/server/users-shared';
import { FormRow, HostField, PasswordFields, emptyPassword, passwordProblem, selectCls, type PasswordState } from './account-fields';
import { PrivilegeGrid, type PrivState } from './privilege-grid';
import { useAccountAction } from './use-account-action';

export type EditView = 'global' | 'database' | 'table' | 'password' | 'login';

const VIEWS: { view: EditView; label: string; icon: typeof Database }[] = [
  { view: 'global', label: 'Global', icon: ShieldCheck },
  { view: 'database', label: 'Database', icon: Database },
  { view: 'table', label: 'Table', icon: Table2 },
  { view: 'password', label: 'Change password', icon: KeyRound },
  { view: 'login', label: 'Login information', icon: UserCog },
];

const link = 'inline-flex items-center gap-1 text-link hover:underline disabled:pointer-events-none disabled:text-muted-foreground disabled:no-underline';

interface Props {
  details: AccountDetails;
  catalog: PrivilegeCatalog;
  me: AccountRef;
  view: EditView;
  db?: string;
  table?: string;
  databases: string[];
  tables: string[] | null;
}

export function EditUser(props: Props) {
  const { details: d, view, me } = props;
  const act = useAccountAction();
  const mine = d.user === me.user && d.host.toLowerCase() === me.host.toLowerCase();
  const ref: AccountRef = { user: d.user, host: d.host };
  const akey = `${d.user}@${d.host}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-normal text-muted-foreground">
          Edit privileges: <span className="text-foreground">User account</span>{' '}
          <span className="font-mono text-xl text-foreground">{accountLabel(d)}</span>
        </h1>
        {d.locked && (
          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-300">
            <Lock className="h-3 w-3" aria-hidden /> Locked
          </span>
        )}
        {mine && <span className="rounded bg-muted px-2 py-0.5 text-xs uppercase text-muted-foreground">you</span>}
        <Link href="/server/users" className="pma-link ml-auto inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> User accounts overview
        </Link>
      </div>

      <nav aria-label="Privilege views" className="flex flex-wrap gap-1 border-b">
        {VIEWS.map(({ view: v, label, icon: Icon }) => (
          <Link
            key={v}
            href={usersEditHref(ref, v)}
            aria-current={view === v ? 'page' : undefined}
            className={cn(
              '-mb-px inline-flex items-center gap-1.5 rounded-t-md border px-3 py-1.5 text-[13px]',
              view === v ? 'border-b-background bg-background font-medium' : 'border-transparent text-link hover:bg-muted',
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
          </Link>
        ))}
      </nav>

      {act.banner}
      {mine && (view === 'global' || view === 'database' || view === 'table') && (
        <Notice>
          You are editing the account you are logged in with. Removing privileges here takes effect immediately and can
          stop parts of this app from working for you.
        </Notice>
      )}

      {view === 'global' && <GlobalView key={akey} {...props} act={act} />}
      {view === 'database' && <DatabaseView key={akey} {...props} act={act} />}
      {view === 'table' && <TableView key={akey} {...props} act={act} />}
      {view === 'password' && <PasswordView key={akey} {...props} act={act} mine={mine} />}
      {view === 'login' && <LoginView key={akey} {...props} act={act} mine={mine} />}
      {act.dialog}
    </div>
  );
}

type Act = ReturnType<typeof useAccountAction>;

function GoBar({ act, onGo, children, label = 'Go' }: { act: Act; onGo: () => void; children?: React.ReactNode; label?: string }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-end gap-2">
      {children}
      <Button size="sm" onClick={onGo} disabled={act.preparing}>
        {act.preparing && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
        {label}
      </Button>
    </div>
  );
}

/* ---------------- Global ---------------- */

function GlobalView({ details: d, catalog, act }: Props & { act: Act }) {
  const [priv, setPriv] = useState<PrivState>({ privs: d.global, grantOption: d.globalGrantOption });
  const ref = { user: d.user, host: d.host };
  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-1.5">
          Global privileges
          <HelpTip label="Global privileges" href="/help/user-accounts#privilege-levels">
            Global privileges apply to every database on the server, including ones created later. Most application
            accounts should have none here and get privileges on their own database instead (Database tab).
          </HelpTip>
        </span>
      }
      icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
      footer={
        <GoBar
          act={act}
          onGo={() =>
            act.prepare({
              title: `Change global privileges of ${accountLabel(d)}`,
              run: (dryRun) => setPrivilegesAction({ account: ref, level: 'global', privileges: priv.privs, grantOption: priv.grantOption }, dryRun),
              success: <>You have updated the privileges for {accountLabel(d)}.</>,
            })
          }
        />
      }
    >
      <PrivilegeGrid
        available={catalog.global}
        value={priv}
        onChange={setPriv}
        note={<span className="text-xs text-muted-foreground">Note: privilege names are the SQL keywords.</span>}
      />
    </Panel>
  );
}

/* ---------------- Database ---------------- */

function DatabaseView(props: Props & { act: Act }) {
  const { details: d, catalog, act, db, databases } = props;
  const router = useRouter();
  const ref = { user: d.user, host: d.host };
  const [choice, setChoice] = useState('');
  const [pattern, setPattern] = useState('');

  const revoke = (pat: string) =>
    act.prepare({
      title: `Revoke all privileges on ${unescapeDbPattern(pat)}`,
      description: 'The account keeps its login and its other privileges.',
      confirmLabel: 'Revoke',
      destructive: true,
      run: (dryRun) => setPrivilegesAction({ account: ref, level: 'database', database: pat, privileges: [], grantOption: false }, dryRun),
      success: <>You have revoked the privileges on {unescapeDbPattern(pat)} for {accountLabel(d)}.</>,
    });

  if (db) {
    const row = d.databases.find((r) => r.pattern === db);
    return (
      <PrivForm
        key={`${db}:${row?.privileges.join()}:${row?.grantOption}`}
        act={act}
        title={
          <>
            Database-specific privileges on <span className="font-mono">{unescapeDbPattern(db)}</span>
            {(/(^|[^\\])%/.test(db) || (/(^|[^\\])_/.test(db) && !databases.includes(db))) && <span className="ml-2 text-xs font-normal text-muted-foreground">(wildcard pattern <code>{db}</code>)</span>}
          </>
        }
        available={catalog.database}
        initial={{ privs: row?.privileges ?? [], grantOption: row?.grantOption ?? false }}
        backHref={usersEditHref(ref, 'database')}
        onRevoke={row ? () => revoke(db) : undefined}
        onGo={(p) =>
          act.prepare({
            title: `Change privileges of ${accountLabel(d)} on ${unescapeDbPattern(db)}`,
            run: (dryRun) => setPrivilegesAction({ account: ref, level: 'database', database: db, privileges: p.privs, grantOption: p.grantOption }, dryRun),
            success: <>You have updated the privileges for {accountLabel(d)}.</>,
          })
        }
      />
    );
  }

  const granted = new Set(d.databases.map((r) => r.pattern));
  const offer = databases.filter((n) => !granted.has(escapeDbPattern(n)) && !granted.has(n));
  // `mydb` granted without escaping its _ is technically a pattern, but only worth flagging when it isn't a real database name
  const isPattern = (p: string) => /(^|[^\\])%/.test(p) || (/(^|[^\\])_/.test(p) && !databases.includes(p));
  const addTarget = choice === '__text' ? pattern.trim() : choice ? escapeDbPattern(choice) : '';

  return (
    <>
      <Panel title="Database-specific privileges" icon={<Database className="h-4 w-4" aria-hidden />} bodyClassName="p-0">
        {d.databases.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">None.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="pma-table min-w-0">
              <thead>
                <tr>
                  <th>Database</th>
                  <th>Privileges</th>
                  <th>Grant</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {d.databases.map((r) => (
                  <tr key={r.pattern}>
                    <td className="font-mono text-xs">
                      {isPattern(r.pattern) ? r.pattern : r.name}
                      {isPattern(r.pattern) && <span className="ml-2 rounded bg-muted px-1.5 font-sans text-[10px] uppercase text-muted-foreground">wildcard</span>}
                    </td>
                    <td className="max-w-[36rem] font-mono text-xs">{summarize(r.privileges, catalog.database, false)}</td>
                    <td>{r.grantOption ? 'Yes' : 'No'}</td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <Link href={usersEditHref(ref, 'database', { db: r.pattern })} className={link} aria-label={`Edit privileges on ${r.name}`}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit privileges
                        </Link>
                        <button type="button" className={`${link} !text-destructive`} onClick={() => revoke(r.pattern)} aria-label={`Revoke privileges on ${r.name}`}>
                          <X className="h-3.5 w-3.5" aria-hidden /> Revoke
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Add privileges on the following database" className="max-w-3xl">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (addTarget) router.push(usersEditHref(ref, 'database', { db: addTarget }));
          }}
        >
          <select aria-label="Database" value={choice} onChange={(e) => setChoice(e.target.value)} className={cn(selectCls, 'w-64')}>
            <option value="">Choose a database…</option>
            {offer.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
            <option value="__text">Use text field (wildcards)…</option>
          </select>
          {choice === '__text' && (
            <Input
              aria-label="Database name pattern"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder="app\_%"
              className="h-8 w-56 font-mono text-[13px]"
            />
          )}
          <Button type="submit" size="sm" variant="outline" disabled={!addTarget}>Go</Button>
          <HelpTip label="Wildcards in database names" href="/help/user-accounts#privilege-levels">
            Choosing from the list grants on exactly that database (any <code>_</code> in its name is escaped as{' '}
            <code>\_</code>). In the text field, <code>%</code> and <code>_</code> are wildcards: <code>app\_%</code>{' '}
            covers every database whose name starts with <code>app_</code>.
          </HelpTip>
        </form>
      </Panel>
    </>
  );
}

/* ---------------- Table ---------------- */

function TableView(props: Props & { act: Act }) {
  const { details: d, catalog, act, db, table, databases, tables } = props;
  const router = useRouter();
  const ref = { user: d.user, host: d.host };

  const revoke = (database: string, t: string) =>
    act.prepare({
      title: `Revoke all privileges on ${database}.${t}`,
      description: 'Column-level privileges on this table (if any) are not changed.',
      confirmLabel: 'Revoke',
      destructive: true,
      run: (dryRun) => setPrivilegesAction({ account: ref, level: 'table', database, table: t, privileges: [], grantOption: false }, dryRun),
      success: <>You have revoked the privileges on {database}.{t} for {accountLabel(d)}.</>,
    });

  if (db && table) {
    const row = d.tables.find((r) => r.database === db && r.table === table);
    return (
      <PrivForm
        key={`${db}.${table}:${row?.privileges.join()}:${row?.grantOption}`}
        act={act}
        title={<>Table-specific privileges on <span className="font-mono">{db}.{table}</span></>}
        available={catalog.table}
        initial={{ privs: row?.privileges ?? [], grantOption: row?.grantOption ?? false }}
        backHref={usersEditHref(ref, 'table')}
        onRevoke={row ? () => revoke(db, table) : undefined}
        extra={row?.columnPrivileges ? <Notice>This account also has column-level privileges ({row.columnPrivileges}) on some columns of this table. They are kept as they are; change them with the SQL tab.</Notice> : null}
        onGo={(p) =>
          act.prepare({
            title: `Change privileges of ${accountLabel(d)} on ${db}.${table}`,
            run: (dryRun) => setPrivilegesAction({ account: ref, level: 'table', database: db, table, privileges: p.privs, grantOption: p.grantOption }, dryRun),
            success: <>You have updated the privileges for {accountLabel(d)}.</>,
          })
        }
      />
    );
  }

  return (
    <>
      <Panel title="Table-specific privileges" icon={<Table2 className="h-4 w-4" aria-hidden />} bodyClassName="p-0">
        {d.tables.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">None.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="pma-table min-w-0">
              <thead>
                <tr>
                  <th>Database</th>
                  <th>Table</th>
                  <th>Privileges</th>
                  <th>Grant</th>
                  <th>Column-specific</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {d.tables.map((r) => (
                  <tr key={`${r.database}.${r.table}`}>
                    <td className="font-mono text-xs">{r.database}</td>
                    <td className="font-mono text-xs">{r.table}</td>
                    <td className="max-w-[30rem] font-mono text-xs">{summarize(r.privileges, catalog.table, false)}</td>
                    <td>{r.grantOption ? 'Yes' : 'No'}</td>
                    <td className="font-mono text-xs">{r.columnPrivileges || 'No'}</td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-3 text-xs">
                        <Link href={usersEditHref(ref, 'table', { db: r.database, table: r.table })} className={link} aria-label={`Edit privileges on ${r.database}.${r.table}`}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit privileges
                        </Link>
                        <button type="button" className={`${link} !text-destructive`} onClick={() => revoke(r.database, r.table)} aria-label={`Revoke privileges on ${r.database}.${r.table}`}>
                          <X className="h-3.5 w-3.5" aria-hidden /> Revoke
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Add privileges on the following table" className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Database"
            value={db ?? ''}
            onChange={(e) => router.push(usersEditHref(ref, 'table', e.target.value ? { db: e.target.value } : undefined))}
            className={cn(selectCls, 'w-56')}
          >
            <option value="">Choose a database…</option>
            {databases.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          {db && tables && (
            <select
              aria-label="Table"
              value=""
              onChange={(e) => e.target.value && router.push(usersEditHref(ref, 'table', { db, table: e.target.value }))}
              className={cn(selectCls, 'w-56')}
            >
              <option value="">{tables.length ? 'Choose a table…' : 'No tables in this database'}</option>
              {tables.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          )}
        </div>
      </Panel>
    </>
  );
}

function PrivForm({
  act, title, available, initial, backHref, onGo, onRevoke, extra,
}: {
  act: Act;
  title: React.ReactNode;
  available: string[];
  initial: PrivState;
  backHref: string;
  onGo: (p: PrivState) => void;
  onRevoke?: () => void;
  extra?: React.ReactNode;
}) {
  const [priv, setPriv] = useState<PrivState>(initial);
  return (
    <>
      <Link href={backHref} className="pma-link inline-flex items-center gap-1 text-sm">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to the list
      </Link>
      {extra}
      <Panel
        title={title}
        icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
        footer={
          <GoBar act={act} onGo={() => onGo(priv)}>
            {onRevoke && (
              <Button size="sm" variant="outline" className="mr-auto text-destructive" onClick={onRevoke} disabled={act.preparing}>
                <X className="mr-1 h-3.5 w-3.5" aria-hidden /> Revoke all
              </Button>
            )}
          </GoBar>
        }
      >
        <PrivilegeGrid available={available} value={priv} onChange={setPriv} />
      </Panel>
    </>
  );
}

/* ---------------- Password ---------------- */

function PasswordView({ details: d, act, mine }: Props & { act: Act; mine: boolean }) {
  const [pw, setPw] = useState<PasswordState>(emptyPassword);
  const [problem, setProblem] = useState<string | null>(null);
  const ref = { user: d.user, host: d.host };
  return (
    <Panel
      title="Change password"
      icon={<KeyRound className="h-4 w-4" aria-hidden />}
      className="max-w-3xl"
      bodyClassName="space-y-2.5"
      footer={
        <GoBar
          act={act}
          onGo={() => {
            const p = passwordProblem(pw);
            setProblem(p);
            if (p) return;
            act.prepare({
              title: `Change the password of ${accountLabel(d)}`,
              description: pw.none ? <span className="text-destructive">The account will have no password.</span> : undefined,
              run: (dryRun) => setPasswordAction({ account: ref, password: pw.none ? null : pw.password }, dryRun),
              success: <>The password for {accountLabel(d)} was changed successfully.</>,
              onDone: () => setPw(emptyPassword),
            });
          }}
        />
      }
    >
      <p className="text-[13px] text-muted-foreground">
        Currently: {d.hasPassword ? 'has a password' : <span className="text-destructive">no password</span>}
        {d.plugin && <> · authentication plugin <code>{d.plugin}</code></>}
      </p>
      {mine && (
        <Notice>
          This is the account you are logged in with. After the change, log out and log in again with the new password.
        </Notice>
      )}
      <PasswordFields value={pw} onChange={setPw} idPrefix="cp" />
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
    </Panel>
  );
}

/* ---------------- Login information ---------------- */

function LoginView({ details: d, act, mine }: Props & { act: Act; mine: boolean }) {
  const router = useRouter();
  const [user, setUser] = useState(d.user);
  const [host, setHost] = useState(d.host);
  const [dropDb, setDropDb] = useState(false);
  const ref = { user: d.user, host: d.host };
  return (
    <>
      <Panel
        title="Change login information"
        icon={<UserRound className="h-4 w-4" aria-hidden />}
        className="max-w-3xl"
        bodyClassName="space-y-2.5"
        footer={
          <GoBar
            act={act}
            onGo={() =>
              act.prepare({
                title: `Rename ${accountLabel(d)}`,
                description: 'RENAME USER keeps the password and every privilege; only the name and host change.',
                run: (dryRun) => renameUserAction({ account: ref, to: { user, host } }, dryRun),
                success: <>The account was renamed to &apos;{user}&apos;@&apos;{host}&apos;.</>,
                onDone: () => router.replace(usersEditHref({ user, host }, 'login')),
              })
            }
          />
        }
      >
        {mine && <Notice>You can&apos;t rename the account you are logged in with.</Notice>}
        <FormRow label="User name" htmlFor="li-user">
          <Input id="li-user" value={user} onChange={(e) => setUser(e.target.value)} className="h-8 w-64" maxLength={80} disabled={mine} />
        </FormRow>
        <FormRow label="Host name" htmlFor="li-host">
          <HostField id="li-host" value={host} onChange={setHost} />
        </FormRow>
      </Panel>

      <Panel title="Account lock" icon={d.locked ? <Lock className="h-4 w-4" aria-hidden /> : <LockOpen className="h-4 w-4" aria-hidden />} className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <span>
            Status: <strong>{d.locked ? 'Locked' : 'Active'}</strong>.{' '}
            <span className="text-muted-foreground">A locked account keeps its privileges but can&apos;t log in.</span>
          </span>
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            disabled={act.preparing || (mine && !d.locked)}
            onClick={() =>
              act.prepare({
                title: `${d.locked ? 'Unlock' : 'Lock'} ${accountLabel(d)}`,
                confirmLabel: d.locked ? 'Unlock' : 'Lock',
                destructive: !d.locked,
                run: (dryRun) => setLockedAction({ accounts: [ref], locked: !d.locked }, dryRun),
                success: <>The account has been {d.locked ? 'unlocked' : 'locked'}.</>,
              })
            }
          >
            {d.locked ? <LockOpen className="mr-1 h-3.5 w-3.5" aria-hidden /> : <Lock className="mr-1 h-3.5 w-3.5" aria-hidden />}
            {d.locked ? 'Unlock account' : 'Lock account'}
          </Button>
        </div>
      </Panel>

      <Panel title="Remove user account" icon={<Trash2 className="h-4 w-4" aria-hidden />} className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <label className="flex items-center gap-2">
            <Checkbox checked={dropDb} onCheckedChange={(v) => setDropDb(v === true)} disabled={mine} />
            Drop the database that has the same name as the user.
          </label>
          <Button
            size="sm"
            variant="destructive"
            className="ml-auto"
            disabled={act.preparing || mine}
            onClick={() =>
              act.prepare({
                title: `Remove ${accountLabel(d)}?`,
                description: dropDb ? <>The account is deleted and the database <code>{d.user}</code> is dropped with all its data.</> : 'The account and all its privileges are deleted.',
                confirmLabel: 'Remove',
                destructive: true,
                run: (dryRun) => dropUsersAction({ accounts: [ref], dropDatabases: dropDb }, dryRun),
                success: 'The user has been deleted.',
                onDone: () => router.push('/server/users'),
              })
            }
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden /> Remove
          </Button>
        </div>
      </Panel>
    </>
  );
}
