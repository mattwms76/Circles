import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fixturePostgresEnvironment } from "./approved-products-source-fixture";

/**
 * With CIRCLES_REQUIRE_POSTGRES=1 (set by `pnpm test:ci`), a missing PostgreSQL server binary is
 * a failure, not a silent skip. Without this, ~110 database suites skipped while the gate read green.
 * Local `pnpm test` stays permissive so a laptop without PostgreSQL can still run the unit suites.
 */
const REQUIRED = [
  {
    name: "PostgreSQL17.11 current safety fixture",
    env: "CIRCLES_SAFETY_PG_BIN",
    fallback: "/usr/lib/postgresql/17/bin",
  },
  {
    name: "PostgreSQL17.11 current approved social fixture",
    env: "CIRCLES_SOCIAL_PG_BIN",
    fallback: "/usr/lib/postgresql/17/bin",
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
  const missing = REQUIRED.flatMap(({ name, env, fallback }) => {
    const bin = process.env[env] || fallback;
    const postgres = join(bin, "postgres");
    if (!(existsSync(join(bin, "initdb")) && existsSync(postgres))) {
      return [`${name} (no PostgreSQL 17.11 binaries in ${bin})`];
    }
    const version = spawnSync(postgres, ["--version"], {
      encoding: "utf8",
      env: fixturePostgresEnvironment(bin),
      timeout: 10_000,
    });
    const actual = `${version.stdout}${version.stderr}`.trim();
    // PGDG builds append a packaging suffix after 17.11.
    if (
      version.status !== 0 ||
      !/^postgres \(PostgreSQL\) 17\.11(?:$| )/.test(actual)
    ) {
      return [
        `${name} (expected postgres (PostgreSQL) 17.11, found ${actual || "unreadable binary"} in ${bin})`,
      ];
    }
    return [];
  });
  if (missing.length > 0) {
    throw new Error(
      `CIRCLES_REQUIRE_POSTGRES=1 but required server binaries are missing: ${missing.join(", ")}. ` +
        "Database suites must not skip silently; install the binaries or run without the flag.",
    );
  }
}
