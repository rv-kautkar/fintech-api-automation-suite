import { defineConfig } from '@playwright/test';
import { env } from './src/config/env';

const shouldStartLocalServer = env.TEST_ENV === 'local' && !process.env.SKIP_WEBSERVER;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: env.BASE_URL,
    extraHTTPHeaders: {
      Accept: 'application/json',
    },
  },
  ...(shouldStartLocalServer
    ? {
        webServer: {
          command: 'npx tsx mock-api/src/server.ts',
          url: `${env.BASE_URL}/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
      }
    : {}),
});
