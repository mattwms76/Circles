import { defineConfig } from "vitest/config";

/** Explicit E2E entry point; never silently skipped or discovered by the default unit glob. */
export default defineConfig({
  test: {
    include: ["tests/live-cleanup-postgres.e2e.ts"],
    globalSetup: ["tests/helpers/require-postgres.setup.ts"],
    env: { RATE_LIMIT_STORE: "memory", CIRCLES_REQUIRE_POSTGRES: "1" },
    maxWorkers: 1,
    testTimeout: 15_000,
  },
});
