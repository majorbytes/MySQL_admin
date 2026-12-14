import { expect, sql, test } from './helpers';

const T = '/db/warehouse/tables/st_test/structure';
const indexes = async () =>
  (await sql<{ n: string }[]>(
    "SELECT DISTINCT INDEX_NAME AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='warehouse' AND TABLE_NAME='st_test' ORDER BY INDEX_NAME='PRIMARY', INDEX_NAME",
  )).map((r) => r.n);

test.describe('table structure', () => {
  test.beforeAll(async () => {
    await sql('DROP TABLE IF EXISTS warehouse.st_test; CREATE TABLE warehouse.st_test (a INT NOT NULL, b VARCHAR(50), c TEXT, d INT NOT NULL, e INT) ENGINE=InnoDB');
  });
  test.afterAll(async () => {
    await sql('DROP TABLE IF EXISTS warehouse.st_test');
  });

  test('indexes, columns and keys from the Structure tab', async ({ page }) => {
    const apply = async (button: RegExp) => {
      await page.getByRole('dialog').or(page.getByRole('alertdialog')).getByRole('button', { name: button }).click();
      await expect(page.getByText('has been altered successfully')).toBeVisible();
    };

    await page.goto(T);
    await expect(page.getByText('No primary key')).toBeVisible();

    await test.step('primary key from the More menu', async () => {
      await page.click('button[aria-label="More actions for a"]');
      await page.getByRole('menuitem', { name: /^Primary/ }).click();
      await apply(/Add primary key/);
    });
    await test.step('unique index on two selected columns', async () => {
      await page.goto(T);
      await page.click('button[aria-label="Select column b"]');
      await page.click('button[aria-label="Select column d"]');
      await page.click('button[aria-label="Unique on selected columns"]');
      await apply(/Add index/);
    });
    await test.step('index on a TEXT column asks for a prefix length', async () => {
      await page.goto(T);
      await page.click('button[aria-label="More actions for c"]');
      await page.getByRole('menuitem', { name: 'Index' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await apply(/Add index|Save index|Create/);
    });
    await test.step('fulltext index', async () => {
      await page.goto(T);
      await page.click('button[aria-label="More actions for b"]');
      await page.getByRole('menuitem', { name: 'Fulltext' }).click();
      await apply(/Add index/);
    });
    await test.step('edit an index', async () => {
      await page.goto(T);
      await page.click(`button[aria-label="Edit index ${(await indexes())[0]}"]`);
      await apply(/Save index/);
    });
    await test.step('replace the primary key', async () => {
      await page.goto(T);
      await page.click('button[aria-label="More actions for d"]');
      await page.getByRole('menuitem', { name: /^Primary/ }).click();
      await apply(/Replace primary key/);
      expect(
        await sql("SELECT COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='warehouse' AND TABLE_NAME='st_test' AND INDEX_NAME='PRIMARY'"),
      ).toEqual([{ COLUMN_NAME: 'd' }]);
    });
    await test.step('add a column after b', async () => {
      await page.goto(T);
      await page.selectOption('select[aria-label="Where to add the column"]', 'after:b');
      await page.getByRole('button', { name: 'Go' }).click();
      await page.getByRole('dialog').locator('input').first().fill('newcol');
      await apply(/Add column|Save|Apply/);
    });
    await test.step('drop two columns', async () => {
      await page.goto(T);
      await page.click('button[aria-label="Select column newcol"]');
      await page.click('button[aria-label="Select column c"]');
      await page.click('button[aria-label="Drop selected columns"]');
      await apply(/Drop 2 columns/);
    });
    await test.step('drop an index', async () => {
      await page.goto(T);
      const name = (await indexes()).find((n) => n !== 'PRIMARY');
      await page.click(`button[aria-label="Drop index ${name}"]`);
      await apply(/Drop index/);
    });
    const cols = await sql<{ c: string }[]>("SELECT GROUP_CONCAT(COLUMN_NAME ORDER BY ORDINAL_POSITION) AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='warehouse' AND TABLE_NAME='st_test'");
    expect(cols[0].c).toBe('a,b,d,e');
  });
});
