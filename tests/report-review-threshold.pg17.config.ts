import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  resolve: {
    alias: {
      "@shared": fileURLToPath(
        new URL("../../Circles-Admin/shared", import.meta.url),
      ),
    },
  },
  test: {
    include: ["tests/report-review-threshold.pg17.ts"],
    environment: "node",
    maxWorkers: 1,
    testTimeout: 20000,
    hookTimeout: 120000,
  },
});
