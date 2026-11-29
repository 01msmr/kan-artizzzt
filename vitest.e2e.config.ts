import { defineConfig } from 'vitest/config';

// E2E gegen simulierte Quest 3 (IWER) in Headless-Chromium. Reihenfolge wichtig: ein Browser, ein Dev-Server.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    globalSetup: ['tests/e2e/global-setup.ts'],
  },
});
