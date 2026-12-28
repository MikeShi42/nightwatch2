import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // A test that only passes on a second try is a bug, so there isn't one.
  retries: 0,
  workers: 4,
  fullyParallel: true,
  forbidOnly: true,
  timeout: 30_000,
  outputDir: 'test-results',
  reporter: 'line',
  use: { trace: 'retain-on-failure' },
});
