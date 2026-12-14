import { defineConfig } from '@playwright/test';

export const AUTH_FILE = 'test-results/.auth/admin.json';

/**
 * End-to-end tests against a running Squeal Admin and a real database server seeded with
 * tests/fixtures/seed.sql + users.sql. See tests/README.md.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  // The tests share one database server, so they run one at a time
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3900',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Signs in once and saves the session cookie: the app allows only 10 sign-ins a minute
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'e2e', dependencies: ['setup'], use: { storageState: AUTH_FILE } },
  ],
});
