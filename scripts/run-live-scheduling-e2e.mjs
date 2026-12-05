#!/usr/bin/env node
/** Only locally created synthetic fixtures. Never consumes inherited credentials or provider settings. */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const project = dirname(dirname(fileURLToPath(import.meta.url)));
if (process.version !== "v22.23.4")
  throw new Error("Live fixture requires Node v22.23.4.");
for (const major of [16, 17]) {
  const result = spawnSync(
    `/usr/lib/postgresql/${major}/bin/postgres`,
    ["--version"],
    { encoding: "utf8", timeout: 5_000 },
  );
  if (
    result.status !== 0 ||
    !result.stdout.startsWith(`postgres (PostgreSQL) ${major}.`)
  )
    throw new Error(`PostgreSQL ${major} is required; no fallback or skip.`);
}
const root = mkdtempSync(join(tmpdir(), "circles-live-scheduling-check-"));
const env = {
  PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
  HOME: join(root, "home"),
  TMPDIR: join(root, "tmp"),
  XDG_CACHE_HOME: join(root, "cache"),
  VITEST_FS_MODULE_CACHE_PATH: join(root, "vitest"),
  NODE_ENV: "test",
  CI: "1",
  CIRCLES_REQUIRE_POSTGRES: "1",
  CIRCLES_DISABLE_DOTENV: "1",
  EXPO_NO_DOTENV: "1",
  EXPO_PUBLIC_APP_ID: "synthetic-circles",
  EXPO_PUBLIC_API_BASE_URL: "http://localhost:3000",
};
try {
  for (const folder of ["home", "tmp", "cache", "vitest"])
    mkdirSync(join(root, folder), { mode: 0o700 });
  console.log(
    "Running local HTTP + private PostgreSQL 16/17 scheduling fixtures; no provider calls.",
  );
  const result = spawnSync(
    process.execPath,
    [
      join(project, "node_modules/vitest/vitest.mjs"),
      "run",
      "--config",
      "vitest.live-scheduling.config.mjs",
    ],
    {
      cwd: project,
      timeout: 180_000,
      stdio: "inherit",
      env,
    },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  // Failure/timeout cleanup is restricted to this runner's private temporary root.
  for (const name of existsSync(env.TMPDIR) ? readdirSync(env.TMPDIR) : []) {
    const match = /^circles-live-pg(16|17)-/.exec(name);
    const data = join(env.TMPDIR, name, "data");
    if (!match || !existsSync(join(data, "postmaster.pid"))) continue;
    const stopped = spawnSync(
      `/usr/lib/postgresql/${match[1]}/bin/pg_ctl`,
      ["-D", data, "-m", "immediate", "-w", "stop"],
      {
        timeout: 30_000,
        stdio: "ignore",
        env,
      },
    );
    if (stopped.status !== 0) {
      process.exitCode = 1;
      throw new Error(
        "Owned fixture cleanup failed; temporary evidence retained.",
      );
    }
  }
  rmSync(root, { recursive: true, force: true });
}
