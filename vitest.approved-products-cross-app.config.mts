import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/approved-products-cross-app.acceptance.ts"],
    testTimeout: 180_000,
    hookTimeout: 30_000,
    maxWorkers: 1,
    env: { RATE_LIMIT_STORE: "memory" },
  },
});
