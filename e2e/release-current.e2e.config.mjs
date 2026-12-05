import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["e2e/release-current.e2e.ts"],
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
