import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * With CIRCLES_REQUIRE_POSTGRES=1 (set by `pnpm test:ci`), a missing PostgreSQL server binary is
 * a failure, not a silent skip. Without this, ~110 database suites skipped while the gate read green.
 * Local `pnpm test` stays permissive so a laptop without PostgreSQL can still run the unit suites.
 */
const REQUIRED = [
  {
    name: "PostgreSQL 17",
    env: "CIRCLES_SAFETY_PG_BIN",
    fallback: "/usr/lib/postgresql/17/bin",
  },
  {
    name: "PostgreSQL 16",
    env: "CIRCLES_SOCIAL_PG_BIN",
    fallback: "/usr/lib/postgresql/16/bin",
  },
];

/**
 * `age` backs the encrypted recovery continuity drill. Without it that test skipped silently in
 * the strict gate, so it is required alongside PostgreSQL.
 */
function ageCliAvailable(): boolean {
  const result = spawnSync("age", ["--version"], { encoding: "utf8" });
  return result.status === 0;
}

export default function setup(): void {
  if (process.env.CIRCLES_REQUIRE_POSTGRES !== "1") return;
  if (!ageCliAvailable()) {
    throw new Error(
      "CIRCLES_REQUIRE_POSTGRES=1 but the `age` CLI is missing. Recovery continuity must not skip silently; install age.",
    );
  }
  const missing = REQUIRED.filter(({ env, fallback }) => {
    const bin = process.env[env] || fallback;
    return !(
      existsSync(join(bin, "initdb")) && existsSync(join(bin, "postgres"))
    );
  }).map(({ name }) => name);
  if (missing.length > 0) {
    throw new Error(
      `CIRCLES_REQUIRE_POSTGRES=1 but required server binaries are missing: ${missing.join(", ")}. ` +
        "Database suites must not skip silently; install the binaries or run without the flag.",
    );
  }
}
