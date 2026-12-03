import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: process.env.TEST_WEB_URL || 'http://localhost:3000',
    locale: 'en-IN',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure'
  }
});
