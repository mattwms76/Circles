import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // archive/ keeps retired code (and its old tests) for reference only; it is never run.
    // Rate limits count in memory under test; tests of the database store pass their own
    // environment to the limiter (tests/rate-limit.test.ts).
    env: { RATE_LIMIT_STORE: "memory" },
    exclude: [...configDefaults.exclude, "archive/**"],
  },
});
