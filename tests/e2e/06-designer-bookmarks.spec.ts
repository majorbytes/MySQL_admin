import { expect, login, SIGNED_OUT, test } from './helpers';

test.describe('designer', () => {
  test('render, drag and save, export, keys only, open a table', async ({ page }) => {
    await page.goto('/db/summit_store/designer');
    await expect(page.locator('[data-table=orders]')).toBeVisible();
    expect(await page.locator('[data-table]').count()).toBeGreaterThanOrEqual(4);

    const handle = page.locator('[data-table=products] text[data-drag]');
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + 210, box.y + 305, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByText('Layout saved')).toBeVisible();
    const before = await page.locator('[data-table=products]').getAttribute('transform');
    await page.reload();
    await expect(page.locator('[data-table=products]')).toHaveAttribute('transform', before!);

    for (const kind of ['SVG', 'PNG', 'PDF']) {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: kind, exact: true }).click()]);
      expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${kind.toLowerCase()}$`));
    }

    await page.getByLabel('Keys only').check();
    await page.getByRole('button', { name: 'Auto layout' }).click();
    await expect(page.getByText('Layout saved')).toBeVisible();
    await page.locator('[data-table=customers] text[data-drag]').dblclick();
    await page.waitForURL(/customers\/structure/);
  });
});

test.describe('bookmarks', () => {
  test('shared bookmarks are seen by other users, private ones are not', async ({ page, browser }) => {
    await page.goto('/db/summit_store/sql');
    await page.locator('.cm-content').first().click();
    await page.keyboard.insertText('SELECT COUNT(*) FROM customers');
    for (const [label, shared] of [['QA shared count', true], ['QA private count', false]] as const) {
      await page.getByRole('button', { name: 'Bookmarks' }).click();
      await page.fill('#bm-label', label);
      if (shared) await page.getByLabel('Let every user access this bookmark').check();
      // In case an earlier run stopped before deleting them
      await page.getByLabel('Replace existing bookmark of same name').check();
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText(/Bookmark ".*" (saved|replaced)/)).toBeVisible();
      await page.keyboard.press('Escape');
    }

    const ctx = await browser.newContext(SIGNED_OUT);
    const other = await ctx.newPage();
    await login(other, 'reporting', 'rep-pass');
    await other.goto('/db/summit_store/sql');
    await other.getByRole('button', { name: 'Bookmarks' }).click();
    const list = other.getByTestId('bookmark-list');
    await expect(list).toContainText('QA shared count');
    await expect(list).not.toContainText('QA private count');
    await expect(other.getByRole('button', { name: 'Delete QA shared count' })).toHaveCount(0);
    await ctx.close();

    await page.goto('/db/summit_store/sql');
    await page.getByRole('button', { name: 'Bookmarks' }).click();
    for (const label of ['QA shared count', 'QA private count']) {
      await page.getByRole('button', { name: 'Delete ' + label }).click();
      await expect(page.getByRole('button', { name: 'Delete ' + label })).toHaveCount(0);
    }
  });
});
