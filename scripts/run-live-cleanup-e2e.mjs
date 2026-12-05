#!/usr/bin/env node
/** Local synthetic fixture only: no inherited DSN, provider key, dotenv, or resident service. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const project = dirname(dirname(fileURLToPath(import.meta.url)));
if (process.version !== "v22.23.4")
  throw new Error("Live fixture requires Node v22.23.4.");
const root = mkdtempSync(join(tmpdir(), "circles-live-check-"));
try {
  for (const folder of ["home", "tmp", "cache"])
    mkdirSync(join(root, folder), { mode: 0o700 });
  const result = spawnSync(
    process.execPath,
    [
      join(project, "node_modules/vitest/vitest.mjs"),
      "run",
      "--config",
      "vitest.live-cleanup.config.mjs",
    ],
    {
      cwd: project,
      timeout: 180_000,
      stdio: "inherit",
      env: {
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: join(root, "home"),
        TMPDIR: join(root, "tmp"),
        XDG_CACHE_HOME: join(root, "cache"),
        NODE_ENV: "test",
        CI: "1",
        CIRCLES_REQUIRE_POSTGRES: "1",
        EXPO_PUBLIC_APP_ID: "synthetic-circles",
        EXPO_PUBLIC_API_BASE_URL: "https://circles.example.test",
      },
    },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
