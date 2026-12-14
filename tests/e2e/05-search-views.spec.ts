import type { Page } from '@playwright/test';
import { expect, sql, test, value } from './helpers';

async function search(page: Page, term: string, mode: string, column = '') {
  await page.goto('/db/summit_store/search');
  await page.fill('#ds-term', term);
  if (column) await page.fill('#ds-col', column);
  await page.getByLabel(mode).check();
  await page.getByRole('button', { name: 'Go' }).click();
  const total = page.getByTestId('search-total').filter({ hasText: 'Total' });
  await total.waitFor();
  return total.innerText();
}

test.describe('database search', () => {
  test('search modes', async ({ page }) => {
    const any = await search(page, 'Missoula Bozeman', 'at least one of the words');
    const all = await search(page, 'Missoula Bozeman', 'all of the words');
    expect(any).toMatch(/Total: [1-9]/);
    expect(any).not.toBe(all);

    expect(await search(page, 'shipped', 'the exact phrase as substring')).toMatch(/Total: [1-9]/);
    await page.click('button[aria-label="Show matches in orders"]');
    await expect(page.locator('li table').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open in SQL' }).first()).toHaveAttribute('href', /sql/);

    expect(await search(page, 'shipped', 'the exact phrase as substring', 'status')).toMatch(/Total: [1-9]/);
    expect(await search(page, '^[A-Z]{3}-[0-9]+$', 'as regular expression')).toMatch(/Total: [1-9]/);
  });
});

test.describe('views', () => {
  test.afterAll(async () => {
    await sql('DROP VIEW IF EXISTS summit_store.qa_top_customers');
  });

  test('create, refuse a duplicate, edit, and keep it after a bad edit', async ({ page }) => {
    const select = async (text: string) => {
      await page.locator('[data-testid=view-select] .cm-content').click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Delete');
      await page.keyboard.insertText(text);
    };
    await page.goto('/db/summit_store');
    await page.getByRole('link', { name: 'Create view' }).click();
    await page.waitForURL(/create-view/);
    await page.fill('#vw-name', 'qa_top_customers');
    await page.selectOption('#vw-alg', 'TEMPTABLE');
    await select('SELECT customer_id, COUNT(*) AS orders, SUM(total) AS spent FROM orders GROUP BY customer_id;');
    await page.getByRole('button', { name: 'Create view' }).click();
    await page.waitForURL(/view=created/);
    expect(Number(await value('SELECT COUNT(*) FROM summit_store.qa_top_customers'))).toBeGreaterThan(0);

    await page.goto('/db/summit_store/create-view');
    await page.fill('#vw-name', 'qa_top_customers');
    await select('SELECT 1');
    await page.getByRole('button', { name: 'Create view' }).click();
    await expect(page.locator('p[role=alert]')).toBeVisible();

    await page.goto('/db/summit_store/tables/qa_top_customers/structure');
    await page.getByRole('link', { name: 'Edit view' }).click();
    await page.waitForURL(/edit=/);
    await page.fill('#vw-cols', 'customer, orders, spent');
    await page.getByRole('button', { name: 'Save view' }).click();
    await expect(page.getByText('has been saved')).toBeVisible();
    expect(await value("SELECT GROUP_CONCAT(COLUMN_NAME ORDER BY ORDINAL_POSITION) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='summit_store' AND TABLE_NAME='qa_top_customers'")).toBe('customer,orders,spent');

    await page.goto('/db/summit_store/create-view?edit=qa_top_customers');
    await select('SELECT nope FROM orders');
    await page.getByRole('button', { name: 'Save view' }).click();
    await expect(page.locator('p[role=alert]')).toBeVisible();
    expect(Number(await value('SELECT COUNT(*) FROM summit_store.qa_top_customers'))).toBeGreaterThan(0);
  });
});
