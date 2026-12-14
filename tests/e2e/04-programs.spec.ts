import type { Page } from '@playwright/test';
import { confirmSql, expect, sql, test, value } from './helpers';

const DB = '/db/warehouse';

async function body(page: Page, text: string) {
  await page.locator('[data-testid=body-editor] .cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(text);
}

test.describe('routines, triggers and events', () => {
  test.afterAll(async () => {
    await sql(`DROP PROCEDURE IF EXISTS warehouse.qa_proc; DROP FUNCTION IF EXISTS warehouse.qa_double; DROP FUNCTION IF EXISTS warehouse.qa_double2;
      DROP TRIGGER IF EXISTS warehouse.qa_upper_name; DROP TRIGGER IF EXISTS warehouse.qa_upper;
      DROP EVENT IF EXISTS warehouse.qa_tick; DROP EVENT IF EXISTS warehouse.qa_tock; DROP EVENT IF EXISTS warehouse.qa_once;
      DELETE FROM warehouse.locations WHERE code='QA1' OR name='tick';`);
  });

  test('routines', async ({ page }) => {
    const dlg = page.getByRole('dialog');
    await test.step('add a procedure with IN and OUT parameters', async () => {
      await page.goto(DB + '/routines');
      await page.getByRole('button', { name: 'Add routine' }).click();
      await page.fill('#rt-name', 'qa_proc');
      await page.getByText('Add parameter').click();
      await page.fill('input[aria-label="Name of parameter 1"]', 'p_in');
      await page.fill('input[aria-label="Type of parameter 1"]', 'INT');
      await page.getByText('Add parameter').click();
      await page.selectOption('select[aria-label="Direction of parameter 2"]', 'OUT');
      await page.fill('input[aria-label="Name of parameter 2"]', 'p_out');
      await page.fill('input[aria-label="Type of parameter 2"]', 'INT');
      await body(page, 'BEGIN\n  SET p_out = p_in * 2;\n  SELECT code, name FROM locations ORDER BY id LIMIT 2;\nEND');
      await dlg.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByText('has been created')).toBeVisible();
    });
    await test.step('execute it', async () => {
      await page.click('button[aria-label="Execute qa_proc"]');
      await page.fill('#ex-0', '21');
      await dlg.getByRole('button', { name: 'Go' }).click();
      await expect(dlg.getByTestId('execute-result')).toContainText('42');
      await page.keyboard.press('Escape');
    });
    await test.step('add and execute a function', async () => {
      await page.goto(DB + '/routines');
      await page.getByRole('button', { name: 'Add routine' }).click();
      await page.fill('#rt-name', 'qa_double');
      await page.selectOption('#rt-type', 'FUNCTION');
      await page.fill('#rt-returns', 'INT');
      await page.getByText('Add parameter').click();
      await page.fill('input[aria-label="Name of parameter 1"]', 'x');
      await page.fill('input[aria-label="Type of parameter 1"]', 'INT');
      await dlg.getByRole('checkbox').last().click(); // Is deterministic
      await body(page, 'RETURN x * 2');
      await dlg.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByText('has been created')).toBeVisible();
      await page.click('button[aria-label="Execute qa_double"]');
      await page.fill('#ex-0', '5');
      await dlg.getByRole('button', { name: 'Go' }).click();
      await expect(dlg.getByTestId('execute-result')).toContainText(/qa_double\s*10$/);
      await page.keyboard.press('Escape');
    });
    await test.step('a failed edit keeps the original', async () => {
      await page.goto(DB + '/routines');
      await page.click('button[aria-label="Edit qa_double"]');
      await body(page, 'RETURN x * ;');
      await dlg.getByRole('button', { name: 'Save' }).click();
      await expect(dlg.getByRole('alert')).toBeVisible();
      await page.keyboard.press('Escape');
      expect(await value('SELECT warehouse.qa_double(4)')).toBe('8');
    });
    await test.step('a failed rename restores the original', async () => {
      await page.goto(DB + '/routines');
      await page.click('button[aria-label="Edit qa_double"]');
      await page.fill('#rt-name', 'qa_double2');
      await body(page, 'RETURN x * ;');
      await dlg.getByRole('button', { name: 'Save' }).click();
      await expect(dlg.getByRole('alert')).toBeVisible();
      await page.keyboard.press('Escape');
      expect(await value('SELECT warehouse.qa_double(4)')).toBe('8');
    });
    await test.step('export', async () => {
      await page.goto(DB + '/routines');
      await page.click('button[aria-label="Export qa_proc"]');
      await expect(page.getByTestId('export-sql')).toContainText(/^DELIMITER \$\$/);
      await page.keyboard.press('Escape');
    });
    await test.step('drop', async () => {
      await page.click('button[aria-label="Drop qa_proc"]');
      await confirmSql(page, /Drop/);
      await expect(page.getByText('has been dropped')).toBeVisible();
      await page.click('button[aria-label="Drop qa_double"]');
      await confirmSql(page, /Drop/);
      expect(await value("SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA='warehouse'")).toBe('0');
    });
  });

  test('triggers', async ({ page }) => {
    const dlg = page.getByRole('dialog');
    await page.goto(DB + '/tables/locations/triggers');
    await page.getByRole('button', { name: 'Add trigger' }).click();
    await page.fill('#tg-name', 'qa_upper_name');
    await body(page, 'SET NEW.name = UPPER(NEW.name)');
    await dlg.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText('has been created')).toBeVisible();
    await sql("INSERT INTO warehouse.locations (code, name) VALUES ('QA1', 'lower name')");
    expect(await value("SELECT name FROM warehouse.locations WHERE code='QA1'")).toBe('LOWER NAME');

    await page.goto(DB + '/triggers');
    await page.click('button[aria-label="Edit qa_upper_name"]');
    await page.fill('#tg-name', 'qa_upper');
    await page.selectOption('#tg-event', 'UPDATE');
    await dlg.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('has been modified')).toBeVisible();
    expect(await value("SELECT EVENT_MANIPULATION FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA='warehouse' AND TRIGGER_NAME='qa_upper'")).toBe('UPDATE');
    await page.click('button[aria-label="Drop qa_upper"]');
    await confirmSql(page, /Drop/);
    await expect(page.getByText('has been dropped')).toBeVisible();
  });

  test('events', async ({ page }) => {
    const dlg = page.getByRole('dialog');
    // MySQL 8 has the scheduler on by default, MariaDB off: put it back the way it was
    const wasOn = (await value('SELECT @@global.event_scheduler')) === 'ON';
    await page.goto(DB + '/events');
    if (!wasOn) {
      await page.getByRole('button', { name: 'Turn on' }).click();
      await confirmSql(page, /Turn on/);
    }
    await expect(page.getByText('Event scheduler status: ON')).toBeVisible();

    await page.getByRole('button', { name: 'Add event' }).click();
    await page.fill('#ev-name', 'qa_tick');
    await page.fill('#ev-every', '1');
    await page.selectOption('select[aria-label="Interval unit"]', 'MINUTE');
    await body(page, "INSERT INTO locations (code, name) VALUES (CONCAT('E', FLOOR(RAND()*1000000)), 'tick')");
    await dlg.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText('has been created')).toBeVisible();

    await page.click('button[aria-label="Disable qa_tick"]');
    await confirmSql(page, /Disable/);
    await expect(page.getByText('has been disabled')).toBeVisible();
    await page.click('button[aria-label="Edit qa_tick"]');
    await page.fill('#ev-name', 'qa_tock');
    await dlg.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('has been modified')).toBeVisible();
    expect(await value("SELECT STATUS FROM information_schema.EVENTS WHERE EVENT_SCHEMA='warehouse' AND EVENT_NAME='qa_tock'")).toBe('DISABLED');

    await page.getByRole('button', { name: 'Add event' }).click();
    await page.fill('#ev-name', 'qa_once');
    await page.selectOption('#ev-type', 'AT');
    await page.fill('#ev-at', '2020-01-01T00:00');
    await body(page, 'SELECT 1');
    await dlg.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText('dropped it right away')).toBeVisible();

    await page.goto(DB + '/events');
    await page.click('button[aria-label="Drop qa_tock"]');
    await confirmSql(page, /Drop/);
    if (!wasOn) {
      await page.getByRole('button', { name: 'Turn off' }).click();
      await confirmSql(page, /Turn off/);
      await expect(page.getByText('Event scheduler status: OFF')).toBeVisible();
    }
  });
});
