import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const connection = process.env.E2E_DATABASE_URL;
if (!connection || !process.env.E2E_SEED_PASSWORD) {
  throw new Error('Set E2E_DATABASE_URL and E2E_SEED_PASSWORD for a disposable local test database.');
}
const database = new URL(connection);
if (!['localhost', '127.0.0.1'].includes(database.hostname) ||
    database.pathname !== '/gulfops_e2e') {
  throw new Error('Browser tests require a local, disposable database named gulfops_e2e.');
}

export default defineConfig({
  testDir: './specs',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60000,
  expect: { timeout: 10000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8091',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node server/main.js',
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    url: 'http://127.0.0.1:8091/api/health',
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      DATABASE_URL: connection, SEED_PASSWORD: process.env.E2E_SEED_PASSWORD,
      COOKIE_SECURE: 'false', HOST: '127.0.0.1', PORT: '8091',
    },
  },
});
