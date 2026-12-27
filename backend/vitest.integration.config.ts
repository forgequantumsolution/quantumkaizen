import { defineConfig } from 'vitest/config';

/**
 * Integration tests: the real Express app (buildApp) driven over HTTP with
 * supertest, on a real Postgres database given by TEST_DATABASE_URL.
 *
 * They never use DATABASE_URL from backend/.env. See tests/integration/support/
 * (db-guard.ts, env.ts) and docs/testing.md.
 *
 * One file at a time: the suites share one database, and the module switches
 * and the installed licence are global state.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    globalSetup: ['tests/integration/support/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
