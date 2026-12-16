import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, sql, test, value } from './helpers';

const dir = mkdtempSync(join(tmpdir(), 'squeal-e2e-'));
function csv(name: string, lines: string[]) {
  const path = join(dir, name);
  writeFileSync(path, lines.join('\n') + '\n');
  return path;
}

async function analyze(page: Page, path: string) {
  await page.goto('/db/warehouse/import');
  await page.setInputFiles('input[type=file]', path);
  await page.getByLabel('A new table designed from this file').check();
  await page.getByRole('button', { name: 'Analyze file' }).click();
  await expect(page.getByTestId('nt-grid')).toBeVisible();
}

test.describe('import into a new table designed from a CSV file', () => {
  test.afterAll(async () => {
    await sql('DROP TABLE IF EXISTS warehouse.qa_people, warehouse.qa_bad, warehouse.qa_dates');
  });

  test('suggests types and keys, then creates and loads the table', async ({ page }) => {
    const path = csv('QA People.csv', [
      'Person ID,Full Name,Birth Date,Balance ($),Active,ZIP,team_id,Note,Last Login',
      '1,"Lee, Ann",12/31/1990,12.50,yes,01234,7,,2026-12-15 08:30:00',
      '2,Bob,1/3/1985,-3.125,no,98101,7,hello,',
      '3,Cy,7/14/2001,1200,Y,10001,9,"multi, part",2026-12-16T09:00:00',
    ]);
    await analyze(page, path);
    await page.fill('#nt-name', 'qa_people');
    const sqlBox = page.getByTestId('nt-sql');
    await expect(sqlBox).toContainText('`person_id` INT UNSIGNED NOT NULL');
    await expect(sqlBox).toContainText('`birth_date` DATE NOT NULL');
    await expect(sqlBox).toContainText('`balance` DECIMAL(');
    await expect(sqlBox).toContainText('`active` TINYINT(1) NOT NULL');
    await expect(sqlBox).toContainText('`zip` VARCHAR(');
    await expect(sqlBox).toContainText('`note` VARCHAR(50) NULL');
    await expect(sqlBox).toContainText('`last_login` DATETIME NULL');
    await expect(sqlBox).toContainText('PRIMARY KEY (`person_id`)');
    await expect(sqlBox).toContainText('INDEX (`team_id`)');

    // Rename a column before creating
    await page.fill('input[aria-label="Column name 2"]', 'name');
    await expect(sqlBox).toContainText('`name` VARCHAR');

    await page.getByRole('button', { name: 'Create table and import' }).click();
    await expect(page.getByText(/Imported in .*3 rows/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'qa_people' }).last()).toBeVisible();

    const rows = await sql<{ name: string; birth_date: string; active: number; zip: string; note: string | null; last_login: string | null }[]>(
      'SELECT name, birth_date, active, zip, note, last_login FROM warehouse.qa_people ORDER BY person_id',
    );
    expect(rows.map((r) => r.name)).toEqual(['Lee, Ann', 'Bob', 'Cy']);
    expect(rows.map((r) => r.birth_date)).toEqual(['1990-12-31', '1985-01-03', '2001-07-14']);
    expect(rows.map((r) => Number(r.active))).toEqual([1, 0, 1]);
    expect(rows[0].zip).toBe('01234');
    expect(rows[0].note).toBeNull();
    expect(rows[1].last_login).toBeNull();
    expect(rows[2].last_login).toBe('2026-12-16 09:00:00');
  });

  test('ambiguous dates ask for the order', async ({ page }) => {
    const path = csv('qa_dates.csv', ['day,label', '01/02/2026,a', '03/04/2026,b']);
    await analyze(page, path);
    await page.fill('#nt-name', 'qa_dates');
    await page.selectOption('select[aria-label="Date order 1"]', 'DMY');
    await page.getByRole('button', { name: 'Create table and import' }).click();
    await expect(page.getByText(/Imported in .*2 rows/)).toBeVisible();
    expect(await value("SELECT day FROM warehouse.qa_dates WHERE label = 'a'")).toBe('2026-02-01');
  });

  test('a failed import removes the new table again', async ({ page }) => {
    const path = csv('qa_bad.csv', ['code,qty', 'A,1', 'B,two']);
    await analyze(page, path);
    await page.fill('#nt-name', 'qa_bad');
    // Too narrow on purpose: "two" is not a number
    await page.fill('input[aria-label="Type 2"]', 'INT');
    await page.getByRole('button', { name: 'Create table and import' }).click();
    await expect(page.getByText(/was removed again/)).toBeVisible();
    await expect(page.getByText(/line 3: .*Incorrect integer value/)).toBeVisible();
    expect(await value("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'warehouse' AND TABLE_NAME = 'qa_bad'")).toBe('0');
  });

  test('a name already in use is refused before anything runs', async ({ page }) => {
    const path = csv('locations.csv', ['code,name', 'X1,Somewhere']);
    await analyze(page, path);
    await expect(page.getByText('A table named locations already exists.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create table and import' })).toBeDisabled();
  });
});
