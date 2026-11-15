import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    isolate: true,
    // Route suites boot an express app and pull in the whole `routes/agents.js`
    // or `routes/issues.js` graph, which costs several seconds on a cold
    // Windows/NTFS checkout. The vitest default of 5s turns that cold start into
    // a spurious "Test timed out in 5000ms", and a timed-out test then cascades
    // into its neighbours. 20s is still short enough to fail a hung test.
    testTimeout: 20_000,
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    pool: "forks",
    sequence: {
      concurrent: false,
      hooks: "list",
    },
    setupFiles: ["./src/__tests__/setup-supertest.ts"],
  },
});
