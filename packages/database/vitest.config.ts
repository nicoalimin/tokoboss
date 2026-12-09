import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // PGlite startup and migration execution can exceed Vitest's 5-second
    // default when the monorepo runs all workspace test suites concurrently.
    testTimeout: 30_000,
  },
});
