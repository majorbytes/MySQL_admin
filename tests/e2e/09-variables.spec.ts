import type { Page } from '@playwright/test';
import { expect, isMariaDB, sql, test, value } from './helpers';

const NAMES = ['max_connections', 'long_query_time', 'time_zone'] as const;
let original: Record<string, string | null> = {};

async function edit(page: Page, name: string) {
  await page.goto('/server/variables');
  await page.fill('input[aria-label="Filter Variable"]', name);
  await page.click(`button[aria-label="Edit ${name}"]`);
  return page.locator(`[aria-label="New value for ${name}"]`);
}

test.describe('server variables', () => {
  test.beforeAll(async () => {
    original = {};
    for (const n of NAMES) original[n] = await value(`SELECT @@global.${n}`);
  });
  test.afterAll(async () => {
    await sql(`SET GLOBAL max_connections = ?, long_query_time = ?, time_zone = ?`, [
      Number(original.max_connections), Number(original.long_query_time), original.time_zone,
    ]);
  });

  test('edit, validate, server errors and reset to default', async ({ page }) => {
    const save = () => page.getByRole('button', { name: 'Save' }).click();

    let box = await edit(page, 'max_connections');
    await box.fill('abc');
    await expect(page.locator('td form p.text-destructive')).toBeVisible();
    await box.fill('180');
    await save();
    await expect(page.getByText('is now')).toBeVisible();
    expect(await value('SELECT @@global.max_connections')).toBe('180');

    box = await edit(page, 'long_query_time');
    await box.fill('2.5');
    await save();
    await expect(page.getByText('is now')).toBeVisible();
    expect(Number(await value('SELECT @@global.long_query_time'))).toBe(2.5);

    box = await edit(page, 'time_zone');
    await box.fill('+00:00');
    await save();
    await expect(page.getByText('is now')).toBeVisible();
    expect(await value('SELECT @@global.time_zone')).toBe('+00:00');

    box = await edit(page, 'time_zone');
    await box.fill('Mars/Olympus');
    await save();
    await expect(page.locator('td form [role=alert]')).toBeVisible();

    await edit(page, 'max_connections');
    await page.getByLabel('Reset to the default').check();
    await save();
    await expect(page.getByText('is now')).toBeVisible();
    expect(await value('SELECT @@global.max_connections')).toBe('151');
  });

  test('read-only variables cannot be edited', async ({ page }) => {
    test.skip(!(await isMariaDB()), 'Only MariaDB reports which variables are read-only');
    await page.goto('/server/variables');
    await page.fill('input[aria-label="Filter Variable"]', 'datadir');
    await expect(page.locator('button[aria-label="Edit datadir"]')).toHaveCount(0);
  });
});
