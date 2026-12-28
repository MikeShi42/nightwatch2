import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/tests/**/*.test.{ts,tsx}'],
    setupFiles: ['./packages/testkit/src/no-network.ts'],
    // A test that only passes sometimes is a bug, so nothing is retried.
    retry: 0,
    // Only a hang should reach this, however busy the Mac is.
    testTimeout: 20_000,
    sequence: { shuffle: true },
    env: { TZ: 'America/Los_Angeles', LANG: 'en_US.UTF-8' },
  },
});
