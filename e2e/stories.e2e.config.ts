import { defineConfig } from "vitest/config";
// Run only through the fixed disposable PG17 runner; no user DSN or fixture switch ships.
export default defineConfig({
  test: {
    include: ["e2e/stories.e2e.ts"],
    environment: "node",
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 15_000,
    hookTimeout: 30_000,
    reporters: ["default"],
  },
});
