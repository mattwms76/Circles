import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// archive/ keeps retired code (and its old tests) for reference only; it is never run.
// Rate limits count in memory under test; tests of the database store pass their own
// environment to the limiter (tests/rate-limit.test.ts).
const shared = {
  env: {
    RATE_LIMIT_STORE: "memory",
    // Offline fixtures still use accepted self-declared age rows. Production boot
    // refuses this flag; the suite never points at Supabase cloud.
    CIRCLES_ALLOW_SELF_DECLARED_AGE: "true",
  },
  exclude: [...configDefaults.exclude, "archive/**"],
};

export default defineConfig({
  test: {
    projects: [
      {
        // Source/contract tests: no "@/" alias, they mock "@/..." specifiers by string.
        test: {
          ...shared,
          name: "unit",
          exclude: [...shared.exclude, "tests/**/*.render.test.tsx"],
        },
      },
      {
        // Behaviour tests that render real screens with react-test-renderer; they need
        // the same "@/" alias as tsconfig/metro so the screen's own imports resolve.
        resolve: {
          alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
        },
        test: {
          ...shared,
          name: "render",
          include: ["tests/**/*.render.test.tsx"],
        },
      },
    ],
  },
});
