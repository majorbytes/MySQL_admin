'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/lib/db/types';
import { SYSTEM_SCHEMAS } from '@/lib/db/types';
import { DdlError } from '@/lib/db/exec-ddl';
import { quoteId } from '@/lib/schema/ddl';
import {
  account, accountExists, diffGrants, getAccountDetails, getCurrentAccount, getPrivilegeCatalog, grantTarget,
  listDatabaseNames, passwordClause, plain, runAccountStatements, type Stmt,
} from '@/lib/server/users';
import { escapeDbPattern, type AccountRef } from '@/lib/server/users-shared';

/** Result of every account action: the statements (passwords masked); `ran` is false for a dry run. */
export interface AccountSqlResult {
  sql: string[];
  ran: boolean;
  elapsedMs: number;
}
type Result = ActionResult<AccountSqlResult>;

const noControl = (s: string) => !/[\u0000-\u001f]/.test(s);
const userName = z.string().max(80, 'Max 80 characters').refine(noControl, 'Invalid character');
const hostName = z
  .string()
  .min(1, 'Enter a host name (% for any host)')
  .max(255)
  .refine((s) => noControl(s) && !/\s/.test(s), 'Host names cannot contain spaces');
const accountRef = z.object({ user: userName, host: hostName });
const password = z.string().max(256).nullable();
const privList = z.array(z.string().max(32)).max(64);

function fail(err: unknown): { ok: false; error: string; code?: string } {
  if (err instanceof DdlError) return { ok: false, error: err.sql ? `${err.message}\n\nFailed statement: ${err.sql}` : err.message, code: err.code };
  if ((err as Error)?.name === 'UnauthenticatedError') return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  return { ok: false, error: (err as Error)?.message ?? 'Request failed' };
}

async function finish(stmts: Stmt[], dryRun: boolean): Promise<Result> {
  if (!stmts.length) return { ok: false, error: 'Nothing to change.' };
  if (dryRun) return { ok: true, data: { sql: stmts.map((s) => s.shown), ran: false, elapsedMs: 0 } };
  const r = await runAccountStatements(stmts);
  revalidatePath('/server/users', 'layout');
  return { ok: true, data: { sql: r.sql, ran: true, elapsedMs: r.elapsedMs } };
}

const same = (a: AccountRef, b: AccountRef) => a.user === b.user && a.host.toLowerCase() === b.host.toLowerCase();

async function requireCatalog() {
  const cat = await getPrivilegeCatalog();
  if (!cat) throw new DdlError("You don't have the privileges to read the mysql.* grant tables.");
  return cat;
}

function checkPrivs(privs: string[], allowed: string[]) {
  const bad = privs.find((p) => !allowed.includes(p));
  if (bad) throw new DdlError(`"${bad}" can't be granted at this level on this server`);
}

/* ---------------- Create ---------------- */

const CreateSchema = z.object({
  user: userName.min(1, 'Enter a user name'),
  host: hostName,
  password,
  global: privList,
  globalGrantOption: z.boolean(),
  database: z.enum(['none', 'create', 'wildcard']),
});

export async function createUserAction(input: z.input<typeof CreateSchema>, dryRun: boolean): Promise<Result> {
  const parsed = CreateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const d = parsed.data;
  try {
    if (await accountExists(d)) return { ok: false, error: `The account '${d.user}'@'${d.host}' already exists.` };
    const cat = await requireCatalog();
    checkPrivs(d.global, cat.global);
    const who = account(d);
    const pw = passwordClause(d.password);
    const stmts: Stmt[] = [{ sql: `CREATE USER ${who} ${pw.sql}`, shown: `CREATE USER ${who} ${pw.shown}` }];
    if (d.global.length || d.globalGrantOption) {
      stmts.push(...diffGrants('*.*', who, { privs: [], grantOption: false }, { privs: d.global, grantOption: d.globalGrantOption }));
    }
    if (d.database === 'create') {
      if (d.user.length > 64 || /[/\\.]/.test(d.user)) return { ok: false, error: `"${d.user}" can't be used as a database name.` };
      if (SYSTEM_SCHEMAS.has(d.user.toLowerCase())) return { ok: false, error: `"${d.user}" is a system schema.` };
      stmts.push(plain(`CREATE DATABASE IF NOT EXISTS ${quoteId(d.user)}`));
      stmts.push(plain(`GRANT ALL PRIVILEGES ON ${quoteId(escapeDbPattern(d.user))}.* TO ${who}`));
    } else if (d.database === 'wildcard') {
      stmts.push(plain(`GRANT ALL PRIVILEGES ON ${quoteId(`${escapeDbPattern(d.user)}\\_%`)}.* TO ${who}`));
    }
    return await finish(stmts, dryRun);
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Drop ---------------- */

export async function dropUsersAction(
  input: { accounts: AccountRef[]; dropDatabases: boolean },
  dryRun: boolean,
): Promise<Result> {
  const parsed = z.object({ accounts: z.array(accountRef).min(1).max(200), dropDatabases: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  try {
    const me = await getCurrentAccount();
    if (parsed.data.accounts.some((a) => same(a, me))) {
      return { ok: false, error: `You can't remove the account you are logged in with ('${me.user}'@'${me.host}').` };
    }
    for (const a of parsed.data.accounts) {
      if (!(await accountExists(a))) return { ok: false, error: `'${a.user}'@'${a.host}' no longer exists. Refresh the page.` };
    }
    const stmts: Stmt[] = [plain(`DROP USER ${parsed.data.accounts.map(account).join(', ')}`)];
    if (parsed.data.dropDatabases) {
      const existing = new Set(await listDatabaseNames());
      const names = [...new Set(parsed.data.accounts.map((a) => a.user))];
      for (const n of names) {
        if (n && existing.has(n) && !SYSTEM_SCHEMAS.has(n.toLowerCase())) stmts.push(plain(`DROP DATABASE ${quoteId(n)}`));
      }
    }
    return await finish(stmts, dryRun);
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Password / lock / rename ---------------- */

export async function setPasswordAction(input: { account: AccountRef; password: string | null }, dryRun: boolean): Promise<Result> {
  const parsed = z.object({ account: accountRef, password }).safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  try {
    if (!(await accountExists(parsed.data.account))) return { ok: false, error: 'This account no longer exists.' };
    const who = account(parsed.data.account);
    const pw = passwordClause(parsed.data.password);
    return await finish([{ sql: `ALTER USER ${who} ${pw.sql}`, shown: `ALTER USER ${who} ${pw.shown}` }], dryRun);
  } catch (e) {
    return fail(e);
  }
}

export async function setLockedAction(input: { accounts: AccountRef[]; locked: boolean }, dryRun: boolean): Promise<Result> {
  const parsed = z.object({ accounts: z.array(accountRef).min(1).max(200), locked: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  try {
    const me = await getCurrentAccount();
    if (parsed.data.locked && parsed.data.accounts.some((a) => same(a, me))) {
      return { ok: false, error: "You can't lock the account you are logged in with." };
    }
    const kw = parsed.data.locked ? 'ACCOUNT LOCK' : 'ACCOUNT UNLOCK';
    return await finish(parsed.data.accounts.map((a) => plain(`ALTER USER ${account(a)} ${kw}`)), dryRun);
  } catch (e) {
    return fail(e);
  }
}

export async function renameUserAction(input: { account: AccountRef; to: AccountRef }, dryRun: boolean): Promise<Result> {
  const parsed = z.object({ account: accountRef, to: z.object({ user: userName.min(1, 'Enter a user name'), host: hostName }) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  const { account: from, to } = parsed.data;
  try {
    if (same(from, to)) return { ok: false, error: 'The new name is the same as the old one.' };
    if (same(from, await getCurrentAccount())) return { ok: false, error: "You can't rename the account you are logged in with." };
    if (!(await accountExists(from))) return { ok: false, error: 'This account no longer exists.' };
    if (await accountExists(to)) return { ok: false, error: `The account '${to.user}'@'${to.host}' already exists.` };
    return await finish([plain(`RENAME USER ${account(from)} TO ${account(to)}`)], dryRun);
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Privileges ---------------- */

const PrivSchema = z.object({
  account: accountRef,
  level: z.enum(['global', 'database', 'table']),
  /** Database-level: the mysql.db pattern (wildcards escaped). Table-level: the plain database name. */
  database: z.string().min(1).max(200).optional(),
  table: z.string().min(1).max(64).optional(),
  privileges: privList,
  grantOption: z.boolean(),
});

export async function setPrivilegesAction(input: z.input<typeof PrivSchema>, dryRun: boolean): Promise<Result> {
  const parsed = PrivSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  const d = parsed.data;
  if (d.level !== 'global' && !d.database) return { ok: false, error: 'Choose a database' };
  if (d.level === 'table' && !d.table) return { ok: false, error: 'Choose a table' };
  try {
    const cat = await requireCatalog();
    checkPrivs(d.privileges, cat[d.level]);
    const details = await getAccountDetails(d.account);
    if (!details) return { ok: false, error: 'This account no longer exists.' };
    let current = { privs: [] as string[], grantOption: false };
    if (d.level === 'global') current = { privs: details.global, grantOption: details.globalGrantOption };
    if (d.level === 'database') {
      const row = details.databases.find((r) => r.pattern === d.database);
      if (row) current = { privs: row.privileges, grantOption: row.grantOption };
    }
    if (d.level === 'table') {
      const row = details.tables.find((r) => r.database === d.database && r.table === d.table);
      if (row) current = { privs: row.privileges, grantOption: row.grantOption };
    }
    const stmts = diffGrants(grantTarget(d.level, d.database, d.table), account(d.account), current, {
      privs: d.privileges,
      grantOption: d.grantOption,
    });
    return await finish(stmts, dryRun);
  } catch (e) {
    return fail(e);
  }
}
