import { confirmSql, expect, sql, test, typeSql, value } from './helpers';

test.describe('basics', () => {
  test('main pages open', async ({ page }) => {
    for (const url of ['/server', '/server/databases', '/server/status', '/server/users', '/server/variables', '/db/summit_store', '/db/summit_store/operations', '/db/summit_store/tables/orders/structure', '/db/summit_store/tables/orders/search', '/help']) {
      const r = await page.goto(url);
      expect(r?.status(), url).toBe(200);
    }
  });

  test('the open database can be folded with its minus button', async ({ page }) => {
    await page.goto('/db/summit_store/tables/orders');
    const item = page.locator('li[role=treeitem]', { has: page.getByRole('button', { name: /(Collapse|Expand) summit_store$/ }) });
    await expect(item).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Collapse summit_store' }).click();
    await expect(item).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'Expand summit_store' }).click();
    await expect(item).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Collapse summit_store' }).click();
    // Opening the database again unfolds it
    await page.goto('/db/warehouse');
    await page.goto('/db/summit_store');
    await expect(item).toHaveAttribute('aria-expanded', 'true');
  });

  test('browse shows rows and the total', async ({ page }) => {
    await page.goto('/db/summit_store/tables/orders');
    await expect(page.getByText(/1,212 total/)).toBeVisible();
  });

  test('SQL tab runs a query', async ({ page }) => {
    await page.goto('/db/summit_store/sql');
    await typeSql(page, 'SELECT COUNT(*) AS n FROM customers;');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(page.getByText('1 row').first()).toBeVisible();
  });

  test('a CALL returning two result sets shows two grids', async ({ page }) => {
    await sql('DROP PROCEDURE IF EXISTS summit_store.e2e_two; CREATE PROCEDURE summit_store.e2e_two() BEGIN SELECT 1 AS a; SELECT 2 AS b, 3 AS c; END');
    await page.goto('/db/summit_store/sql');
    await typeSql(page, 'CALL e2e_two();');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(page.getByText('-- result set 2')).toBeVisible();
    await expect(page.locator('th', { hasText: /^c/ }).first()).toBeVisible();
    await sql('DROP PROCEDURE summit_store.e2e_two');
  });

  test('edit a row', async ({ page }) => {
    const stock = String(500 + Math.floor(Math.random() * 400));
    await page.goto('/db/summit_store/tables/products');
    await page.click('button[aria-label="Edit row 1"]');
    await page.getByRole('dialog').locator('#f-stock').fill(stock);
    await page.getByRole('dialog').getByRole('button', { name: /Save/ }).click();
    await expect(page.getByText(/Updated|saved/i).first()).toBeVisible();
    expect(await value('SELECT stock FROM summit_store.products WHERE id = 1')).toBe(stock);
  });

  test('copy, rename and drop a database', async ({ page }) => {
    await sql('DROP DATABASE IF EXISTS e2e_copy; DROP DATABASE IF EXISTS e2e_renamed');
    await page.goto('/db/summit_store/operations');
    await page.fill('input[aria-label="Copy to database"]', 'e2e_copy');
    await page.locator('section:has-text("Copy database to") button:has-text("Go")').click();
    await confirmSql(page);
    await expect(page.getByText('has been copied to e2e_copy')).toBeVisible({ timeout: 60_000 });
    expect(await value("SELECT COUNT(*) FROM e2e_copy.orders")).toBe('1212');

    await page.goto('/db/e2e_copy/operations');
    await page.fill('input[aria-label="New database name"]', 'e2e_renamed');
    await page.locator('section:has-text("Rename database to") button:has-text("Go")').click();
    await confirmSql(page);
    await page.waitForURL(/e2e_renamed/, { timeout: 60_000 });
    expect(await value("SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME IN ('e2e_copy','e2e_renamed')")).toBe('1');
    await sql('DROP DATABASE IF EXISTS e2e_renamed');
  });

  test('SQL export of a database', async ({ page }) => {
    const r = await page.request.get('/api/export?database=summit_store&format=sql&structure=1&data=1&triggers=1&routines=1&events=1');
    expect(r.status()).toBe(200);
    const text = await r.text();
    expect(text).toContain('CREATE TABLE `orders`');
    expect(text).toContain('DELIMITER ;;');
  });
});
