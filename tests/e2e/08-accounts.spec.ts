import mysql from 'mysql2/promise';
import { confirmSql, DB, expect, login, SIGNED_OUT, sql, test } from './helpers';

const E = (view: string) => `/server/users/edit?user=qa_user&host=%25&view=${view}`;
const canLogin = async (user: string, password: string) => {
  try {
    const c = await mysql.createConnection({ host: DB.host, port: DB.port, user, password });
    await c.end();
    return true;
  } catch {
    return false;
  }
};

test.describe('user accounts', () => {
  test.beforeAll(async () => {
    await sql("DROP USER IF EXISTS 'qa_user'@'%', 'qa_user2'@'10.0.0.%'; DROP DATABASE IF EXISTS qa_user; DROP DATABASE IF EXISTS qa_user2");
  });
  test.afterAll(async () => {
    await sql("DROP USER IF EXISTS 'qa_user'@'%', 'qa_user2'@'10.0.0.%'; DROP DATABASE IF EXISTS qa_user; DROP DATABASE IF EXISTS qa_user2");
  });

  test('add, grant, change password, lock, rename and remove', async ({ page }) => {
    await test.step('add with a database of the same name', async () => {
      await page.goto('/server/users/new');
      await page.fill('#nu-user', 'qa_user');
      await page.fill('#nu-pw', 'S3cret-pass');
      await page.fill('#nu-pw2', 'S3cret-pass');
      await page.getByLabel(/Create database with same name/).check();
      await page.getByText('PROCESS', { exact: true }).click();
      await page.getByRole('button', { name: 'Go' }).click();
      const shown = await confirmSql(page, /Add user account/);
      expect(shown).not.toContain('S3cret');
      await expect(page.getByText('You have added a new user')).toBeVisible();
      expect(await canLogin('qa_user', 'S3cret-pass')).toBe(true);
    });
    await test.step('database privileges', async () => {
      await page.goto(E('database'));
      await page.selectOption('select[aria-label=Database]', 'summit_store');
      await page.getByRole('button', { name: 'Go' }).click();
      await page.waitForURL(/db=summit/);
      await page.getByText('SELECT', { exact: true }).click();
      await page.getByText('INSERT', { exact: true }).click();
      await page.getByRole('button', { name: 'Go' }).click();
      await confirmSql(page);
      await expect(page.getByText('You have updated the privileges')).toBeVisible();
      const grants = (await sql("SHOW GRANTS FOR 'qa_user'@'%'")).map((r) => Object.values(r)[0]).join('\n');
      expect(grants).toMatch(/GRANT SELECT, INSERT ON `summit(\\)?_store`\.\*/);
    });
    await test.step('table privileges, then revoke', async () => {
      await page.goto(E('table'));
      await page.selectOption('select[aria-label=Database]', 'warehouse');
      await page.waitForURL(/db=warehouse/);
      await page.selectOption('select[aria-label=Table]', 'locations');
      await page.waitForURL(/table=locations/);
      await page.getByText('UPDATE', { exact: true }).click();
      await page.getByRole('button', { name: 'Go' }).click();
      await confirmSql(page);
      await page.goto(E('table'));
      await page.click('button[aria-label="Revoke privileges on warehouse.locations"]');
      await confirmSql(page, /Revoke/);
    });
    await test.step('change password (never shown)', async () => {
      await page.goto(E('password'));
      await page.fill('#cp-pw', 'N3w-pass');
      await page.fill('#cp-pw2', 'N3w-pass');
      await page.getByRole('button', { name: 'Go' }).click();
      expect(await confirmSql(page)).not.toContain('N3w');
      expect(await canLogin('qa_user', 'N3w-pass')).toBe(true);
    });
    await test.step('lock and unlock', async () => {
      await page.goto('/server/users');
      await page.click(`button[aria-label="Lock 'qa_user'@'%'"]`);
      await confirmSql(page, /Lock/);
      await expect(page.getByText('has been locked')).toBeVisible();
      expect(await canLogin('qa_user', 'N3w-pass')).toBe(false);
      await page.click(`button[aria-label="Unlock 'qa_user'@'%'"]`);
      await confirmSql(page, /Unlock/);
      expect(await canLogin('qa_user', 'N3w-pass')).toBe(true);
    });
    await test.step('rename the account', async () => {
      await page.goto(E('login'));
      await page.fill('#li-user', 'qa_user2');
      await page.selectOption('select[aria-label="Host name type"]', 'text');
      await page.fill('#li-host', '10.0.0.%');
      await page.getByRole('button', { name: 'Go' }).click();
      await confirmSql(page);
      await page.waitForURL(/user=qa_user2/);
      expect(await sql("SELECT Host FROM mysql.user WHERE User = 'qa_user2'")).toEqual([{ Host: '10.0.0.%' }]);
    });
    await test.step('cannot remove yourself', async () => {
      await page.goto('/server/users');
      await expect(page.getByRole('checkbox', { name: `Select '${DB.user}'@'%'` })).toBeDisabled();
    });
    await test.step('remove with its database', async () => {
      await sql('CREATE DATABASE qa_user2');
      await page.getByRole('checkbox', { name: `Select 'qa_user2'@'10.0.0.%'` }).click();
      await page.getByRole('checkbox', { name: 'Drop the databases that have the same names as the users' }).click();
      await page.getByRole('button', { name: 'Go' }).last().click();
      await confirmSql(page, /Remove/);
      await expect(page.getByText('deleted successfully')).toBeVisible();
      expect(await sql("SELECT User FROM mysql.user WHERE User LIKE 'qa_user%'")).toEqual([]);
      expect(await sql("SHOW DATABASES LIKE 'qa_user2'")).toEqual([]);
    });
  });
});

test.describe('several servers', () => {
  test('sign in to a second account, switch and sign out', async ({ browser }) => {
    const ctx = await browser.newContext(SIGNED_OUT);
    const page = await ctx.newPage();
    await login(page);
    const current = page.getByRole('button', { name: 'Current server' });

    await page.goto('/db/summit_store/tables/orders');
    await current.click();
    await page.getByRole('menuitem', { name: /Sign in to another server/ }).click();
    await page.waitForURL(/add=1/);
    await page.fill('input[name=host]', DB.host);
    await page.fill('input[name=port]', String(DB.port));
    await page.fill('input[name=user]', 'reporting');
    await page.fill('input[name=password]', 'rep-pass');
    await Promise.all([page.waitForURL('**/server'), page.getByRole('button', { name: 'Connect' }).click()]);
    await expect(current).toContainText('reporting');
    await expect(page.locator('nav[aria-label=Databases]')).not.toContainText('warehouse');

    await current.click();
    await Promise.all([page.waitForURL('**/server'), page.getByRole('menuitem', { name: new RegExp(`Switch to ${DB.user}@`) }).click()]);
    await expect(current).toContainText(DB.user);
    await expect(page.locator('nav[aria-label=Databases]')).toContainText('warehouse');

    await current.click();
    await Promise.all([page.waitForURL('**/server'), page.getByRole('menuitem', { name: 'Sign out of this server' }).click()]);
    await expect(current).toContainText('reporting');

    await current.click();
    await Promise.all([page.waitForURL('**/connect'), page.getByRole('menuitem', { name: /Sign out of (all servers|this server)/ }).click()]);
    expect((await ctx.cookies()).some((c) => c.name === 'dbx_session')).toBe(false);
    await ctx.close();
  });
});
