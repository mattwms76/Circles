import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // archive/ keeps retired code (and its old tests) for reference only; it is never run.
    exclude: [...configDefaults.exclude, "archive/**"],
  },
});
