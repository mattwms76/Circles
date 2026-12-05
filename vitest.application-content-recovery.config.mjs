import { defineConfig } from "vitest/config";

/** Owned synthetic recovery E2E only; never discovered by the ordinary unit glob. */
export default defineConfig({
  test: {
    include: [
      "tests/application-content-recovery.e2e.ts",
      "tests/current-daily-health-0067.test.ts",
    ],
    globalSetup: [
      "tests/helpers/require-postgres.setup.ts",
      "tests/helpers/require-release-isolation.setup.ts",
    ],
    environment: "node",
    env: { RATE_LIMIT_STORE: "memory" },
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 15000,
    hookTimeout: 120000,
  },
});
