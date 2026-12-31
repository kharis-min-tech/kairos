import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    // Building 58 tables from 79 migration files in-process is not fast.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
