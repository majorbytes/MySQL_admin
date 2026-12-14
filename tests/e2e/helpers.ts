import { test as base, expect, type Page } from '@playwright/test';
import mysql from 'mysql2/promise';

/** Where the tests' database server is (the app must be allowed to reach it: ALLOWED_DB_HOSTS). */
export const DB = {
  host: process.env.E2E_DB_HOST ?? '127.0.0.1',
  port: Number(process.env.E2E_DB_PORT ?? 3306),
  user: process.env.E2E_DB_USER ?? 'admin',
  password: process.env.E2E_DB_PASSWORD ?? 'demo-pass',
};

let conn: mysql.Connection | null = null;

/** Direct SQL for setting up and checking (not through the app). */
export async function sql<T = mysql.RowDataPacket[]>(text: string, values?: unknown[]): Promise<T> {
  conn ??= await mysql.createConnection({ ...DB, multipleStatements: true, dateStrings: true });
  const [rows] = await conn.query(text, values);
  return rows as T;
}

/** First column of the first row. */
export async function value(text: string, values?: unknown[]): Promise<string | null> {
  const rows = await sql<mysql.RowDataPacket[]>(text, values);
  const v = rows[0] ? Object.values(rows[0])[0] : null;
  return v == null ? null : String(v);
}

let flavor: 'mysql' | 'mariadb' | null = null;
export async function isMariaDB() {
  flavor ??= /mariadb/i.test((await value('SELECT VERSION()')) ?? '') ? 'mariadb' : 'mysql';
  return flavor === 'mariadb';
}

export async function login(page: Page, user = DB.user, password = DB.password, add = false) {
  await page.goto(add ? '/connect?add=1' : '/connect');
  await page.fill('input[name=host]', DB.host);
  await page.fill('input[name=port]', String(DB.port));
  await page.fill('input[name=user]', user);
  await page.fill('input[name=password]', password);
  await Promise.all([page.waitForURL('**/server'), page.getByRole('button', { name: 'Connect' }).click()]);
}

/** Replaces the text of the first (or given) CodeMirror editor on the page. */
export async function typeSql(page: Page, text: string, editor = page.locator('.cm-content').first()) {
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(text);
}

/** Confirms the "Do you really want to…" dialog and returns the SQL it showed. */
export async function confirmSql(page: Page, button: RegExp | string = /^(Go|OK)$/) {
  const d = page.getByRole('alertdialog');
  await d.waitFor();
  const shown = await d.locator('pre').innerText();
  await d.getByRole('button', { name: button }).click();
  await d.waitFor({ state: 'hidden' });
  return shown;
}

/** `test` with a page (signed in as admin by auth.setup.ts) that fails the test on any uncaught browser error. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(page);
    expect(errors, 'uncaught errors in the browser').toEqual([]);
  },
});

export { expect };

/** Options for a second browser context that starts signed out. */
export const SIGNED_OUT = { storageState: { cookies: [], origins: [] } };

base.afterAll(async () => {
  await conn?.end().catch(() => {});
  conn = null;
});
