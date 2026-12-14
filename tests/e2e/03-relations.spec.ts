import { confirmSql, expect, sql, test, value } from './helpers';

const R = '/db/warehouse/tables/fk_child/structure/relation';

test.describe('relation view (foreign keys)', () => {
  test.beforeAll(async () => {
    await sql(`DROP TABLE IF EXISTS warehouse.fk_child; DROP TABLE IF EXISTS warehouse.fk_parent;
      CREATE TABLE warehouse.fk_parent (id INT PRIMARY KEY, code VARCHAR(10) NOT NULL UNIQUE) ENGINE=InnoDB;
      CREATE TABLE warehouse.fk_child (id INT PRIMARY KEY, parent_id INT, parent_code VARCHAR(10)) ENGINE=InnoDB;
      INSERT INTO warehouse.fk_parent VALUES (1,'a'),(2,'b');
      INSERT INTO warehouse.fk_child VALUES (1,1,'a'),(2,2,'zz');`);
  });
  test.afterAll(async () => {
    await sql('DROP TABLE IF EXISTS warehouse.fk_child; DROP TABLE IF EXISTS warehouse.fk_parent');
  });

  test('add, edit, fix violating rows and drop', async ({ page }) => {
    await test.step('from the column menu', async () => {
      await page.goto('/db/warehouse/tables/fk_child/structure');
      await page.click('button[aria-label="More actions for parent_id"]');
      await page.getByRole('menuitem', { name: 'Foreign key…' }).click();
      await page.waitForURL(/relation\?column=parent_id/);
      const d = page.getByRole('dialog');
      await d.locator('#fk-table').selectOption('fk_parent');
      await expect(d.locator('select[aria-label="Referenced column 1"]')).toHaveValue('id');
      await d.locator('#fk-name').fill('fk_child_parent');
      await d.getByRole('button', { name: 'Add constraint' }).click();
      await expect(page.getByText('altered successfully')).toBeVisible();
    });
    await test.step('edit to ON DELETE CASCADE', async () => {
      await page.goto(R);
      await page.click('button[aria-label="Edit foreign key fk_child_parent"]');
      const d = page.getByRole('dialog');
      await d.locator('#fk-del').selectOption('CASCADE');
      await d.getByRole('button', { name: 'Save constraint' }).click();
      await expect(page.getByText('altered successfully')).toBeVisible();
      expect(await value("SELECT DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='warehouse' AND CONSTRAINT_NAME='fk_child_parent'")).toBe('CASCADE');
    });
    await test.step('rows that break the key get a hint', async () => {
      await page.goto(R);
      await page.getByRole('button', { name: 'Add constraint' }).click();
      const d = page.getByRole('dialog');
      await d.locator('select[aria-label="Column 1"]').selectOption('parent_code');
      await d.locator('#fk-table').selectOption('fk_parent');
      await d.locator('select[aria-label="Referenced column 1"]').selectOption('code');
      await d.locator('#fk-del').selectOption('SET NULL');
      await d.getByRole('button', { name: 'Add constraint' }).click();
      await expect(d.getByRole('alert')).toContainText('existing rows');
      await sql("UPDATE warehouse.fk_child SET parent_code='b' WHERE id=2");
      await d.getByRole('button', { name: 'Add constraint' }).click();
      await expect(page.getByText('altered successfully')).toBeVisible();
    });
    await test.step('the parent lists who references it', async () => {
      await page.goto('/db/warehouse/tables/fk_parent/structure/relation');
      await expect(page.getByRole('link', { name: 'fk_child' }).first()).toBeVisible();
    });
    await test.step('drop', async () => {
      await page.goto(R);
      await page.click('button[aria-label="Drop foreign key fk_child_parent"]');
      await confirmSql(page, 'Drop');
      await expect(page.getByText('has been dropped')).toBeVisible();
      expect(await value("SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='warehouse' AND TABLE_NAME='fk_child'")).toBe('1');
    });
  });
});
