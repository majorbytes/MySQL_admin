import { expect, test } from './helpers';

const tables = (t: string[]) => encodeURIComponent(JSON.stringify(t));

test.describe('export', () => {
  test('formats from the API', async ({ page }) => {
    const get = (q: string) => page.request.get('/api/export?' + q);

    const json = await get(`database=summit_store&tables=${tables(['orders'])}&format=json&filters=` + encodeURIComponent(JSON.stringify([{ column: 'status', op: 'eq', value: 'pending' }])));
    expect(json.status()).toBe(200);
    const parsed = JSON.parse(await json.text());
    expect(JSON.stringify(parsed)).toContain('pending');
    expect(JSON.stringify(parsed)).not.toContain('"shipped"');

    const xlsx = await get('database=summit_store&format=xlsx');
    expect(xlsx.status()).toBe(200);
    expect(xlsx.headers()['content-type']).toContain('spreadsheetml');
    const bytes = await xlsx.body();
    expect(bytes.subarray(0, 2).toString()).toBe('PK');

    const csv = await get(`database=warehouse&tables=${tables(['locations'])}&format=csv`);
    expect(csv.status()).toBe(200);
    expect((await csv.text()).split('\n')[0]).toContain('code');

    const gz = await get('database=summit_store&format=json&gzip=1');
    expect([...(await gz.body()).subarray(0, 2)]).toEqual([0x1f, 0x8b]);
  });

  test('database export page downloads', async ({ page }) => {
    await page.goto('/db/summit_store/export');
    await page.getByLabel('Excel (.xlsx)').check();
    await expect(page.getByLabel('Compress (.gz)')).toHaveCount(0);
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /Download/ }).click()]);
    expect(d.suggestedFilename()).toMatch(/summit_store.*\.xlsx$/);
  });
});
