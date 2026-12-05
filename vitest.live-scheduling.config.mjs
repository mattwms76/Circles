import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/live-scheduling-postgres.e2e.ts"],
    globalSetup: ["tests/helpers/require-postgres.setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
