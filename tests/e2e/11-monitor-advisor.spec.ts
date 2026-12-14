import { expect, sql, test } from './helpers';

test.describe('status monitor and advisor', () => {
  test('monitor draws live charts from new samples', async ({ page }) => {
    await page.goto('/server/status/monitor');
    await page.selectOption('select[aria-label="Refresh rate"]', '2');
    for (const id of ['connections', 'questions', 'statements', 'traffic', 'rows', 'slow']) {
      await expect(page.locator(`[data-chart=${id}] svg`)).toBeVisible();
    }
    // Some activity between samples, so the rate charts have something to show
    for (let i = 0; i < 3; i++) {
      await sql('SELECT COUNT(*) FROM summit_store.orders');
      await page.waitForTimeout(1200);
    }
    await expect(page.locator('[data-chart=questions] svg path[d^="M"]')).toHaveCount(1, { timeout: 20_000 });
    await expect(page.getByTestId('now-questions')).toHaveText(/\d/);

    // Hover shows a tooltip with the time and value
    const box = (await page.locator('[data-chart=questions] svg').boundingBox())!;
    await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
    await expect(page.getByRole('tooltip')).toContainText('Queries:');

    await page.getByLabel('Show the latest values as a table').check();
    await expect(page.getByTestId('monitor-table')).toContainText('Threads_connected');

    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByText(/^Paused\./)).toBeVisible();
    await expect(page.getByText("Couldn't read the server status")).toHaveCount(0);
  });

  test('advisor lists findings with links to the variables', async ({ page }) => {
    const before = (await sql<{ v: number }[]>('SELECT @@global.long_query_time AS v'))[0].v;
    await sql('SET GLOBAL long_query_time = 12');
    try {
      await page.goto('/server/status/advisor');
      await expect(page.getByTestId('advisor-summary')).toContainText(/\d+ checks passed/);
      const card = page.locator('[data-rule=long-query-time]');
      await expect(card).toContainText('long_query_time is 12 seconds');
      await card.getByRole('link', { name: 'long_query_time' }).click();
      await page.waitForURL(/variables\?filter=long_query_time/);
      await expect(page.locator('input[aria-label="Filter Variable"]')).toHaveValue('long_query_time');
    } finally {
      await sql('SET GLOBAL long_query_time = ?', [Number(before)]);
    }
  });
});
