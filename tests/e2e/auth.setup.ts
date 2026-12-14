import { test as setup } from '@playwright/test';
import { AUTH_FILE } from '../../playwright.config';
import { login } from './helpers';

setup('sign in as admin', async ({ page }) => {
  await login(page);
  await page.context().storageState({ path: AUTH_FILE });
});
