import { expect, test } from './helpers';

test.describe('database query builder', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/db/summit_store/query');
    await page.getByRole('button', { name: 'Reset' }).click();
  });

  test('joins along foreign keys, criteria, sort and run', async ({ page }) => {
    const sqlBox = page.getByTestId('qbe-sql');
    await page.selectOption('select[aria-label="Column 1"]', 'customers.last_name');
    await page.selectOption('select[aria-label="Column 2"]', 'orders.status');
    await page.selectOption('select[aria-label="Column 3"]', 'orders.total');
    await page.selectOption('select[aria-label="Aggregate 3"]', 'SUM');
    await page.fill('input[aria-label="Alias 3"]', 'spent');
    await page.fill('input[aria-label="Criteria row 1 column 2"]', 'shipped');
    await page.selectOption('select[aria-label="Sort 3"]', 'DESC');

    await expect(sqlBox).toContainText('INNER JOIN `orders` ON `orders`.`customer_id` = `customers`.`id`');
    await expect(sqlBox).toContainText("WHERE `orders`.`status` = 'shipped'");
    await expect(sqlBox).toContainText('GROUP BY `customers`.`last_name`, `orders`.`status`');
    await expect(sqlBox).toContainText('ORDER BY SUM(`orders`.`total`) DESC');

    // An OR row
    await page.getByRole('button', { name: 'Add criteria row' }).click();
    await page.fill('input[aria-label="Criteria row 2 column 2"]', "= 'pending'");
    await expect(sqlBox).toContainText("WHERE `orders`.`status` = 'shipped'\n   OR `orders`.`status` = 'pending'");

    // Remembered when coming back
    await page.goto('/db/summit_store/sql');
    await page.goto('/db/summit_store/query');
    await expect(page.locator('select[aria-label="Column 3"]')).toHaveValue('orders.total');

    await page.getByRole('button', { name: 'Submit query' }).click();
    await page.waitForURL(/\/sql\?sql=/);
    await expect(page.getByText(/\d+ rows?/).first()).toBeVisible();
    await expect(page.locator('th', { hasText: 'spent' }).first()).toBeVisible();
  });

  test('three tables through order_items', async ({ page }) => {
    await page.selectOption('select[aria-label="Column 1"]', 'customers.email');
    await page.selectOption('select[aria-label="Column 2"]', 'products.name');
    await page.getByLabel('Use table orders').check();
    await page.getByLabel('Use table order_items').check();
    const sqlBox = page.getByTestId('qbe-sql');
    await expect(sqlBox).toContainText('JOIN `orders`');
    await expect(sqlBox).toContainText('JOIN `order_items`');
    await expect(sqlBox).toContainText('JOIN `products`');
    await expect(page.getByRole('note')).toHaveCount(0);
  });

  test('tables without a key are cross-joined with a warning', async ({ page }) => {
    await page.goto('/db/warehouse/query');
    await page.getByRole('button', { name: 'Reset' }).click();
    await page.selectOption('select[aria-label="Column 1"]', 'locations.code');
    await page.getByLabel('Use table stock_moves').check();
    await expect(page.getByRole('note')).toContainText('No foreign key links');
    await expect(page.getByTestId('qbe-sql')).toContainText('CROSS JOIN `stock_moves`');
  });
});
