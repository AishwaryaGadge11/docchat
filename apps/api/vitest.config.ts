import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // DB-backed tests run serially against one shared Postgres.
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
