#!/usr/bin/env node
/**
 * Local merge gate. Runs the same checks as the main CI job, in order, and stops at the
 * first failure. Use it before every push or merge, and always while GitHub Actions is
 * unavailable.
 *
 *   pnpm verify          format, env template, types, lint, tests, remediation contracts, API build
 *   pnpm verify:quick    format, types and lint only (what the pre-push hook runs)
 *
 * The full run uses `test:ci` (PostgreSQL-backed suites must run, not skip) when a local
 * PostgreSQL is available, and says so plainly when it falls back to `test`.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const MIN_NODE = [22, 12];

export function nodeVersionOk(version = process.versions.node) {
  const [major, minor] = version.split(".").map(Number);
  return major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
}

/**
 * True when `test:ci` can run: the same PostgreSQL 16 and 17 server binaries and `age` CLI that
 * tests/helpers/require-postgres.setup.ts requires (and CI installs).
 */
export function hasLocalPostgres(env = process.env, exists = existsSync) {
  if (env.CIRCLES_VERIFY_SKIP_POSTGRES === "1") return false;
  const bins = [
    env.CIRCLES_SAFETY_PG_BIN || "/usr/lib/postgresql/17/bin",
    env.CIRCLES_SOCIAL_PG_BIN || "/usr/lib/postgresql/16/bin",
  ];
  if (
    !bins.every((bin) => exists(`${bin}/initdb`) && exists(`${bin}/postgres`))
  ) {
    return false;
  }
  const path = (env.PATH ?? "").split(":").filter(Boolean);
  return path.some((dir) => exists(`${dir}/age`));
}

/** The ordered steps for a run. Each step is [label, pnpm script arguments]. */
export function verifySteps({ quick = false, postgres = false } = {}) {
  const steps = [
    ["Formatting", ["format:check"]],
    ["TypeScript", ["check"]],
    ["ESLint (zero warnings)", ["lint:ci", "--max-warnings=0"]],
  ];
  if (quick) return steps;
  return [
    ["Formatting", ["format:check"]],
    ["Environment template", ["check:env", "--template"]],
    ...steps.slice(1),
    postgres
      ? ["Tests (PostgreSQL suites required)", ["test:ci"]]
      : ["Tests (PostgreSQL suites may skip)", ["test"]],
    ["Database remediation contracts", ["test:database-remediation"]],
    ["API build", ["build"]],
  ];
}

function main(argv) {
  const quick = argv.includes("--quick");
  if (!nodeVersionOk()) {
    console.error(
      `verify: Node ${process.versions.node} is too old; this repo needs Node >=${MIN_NODE.join(".")} (see .nvmrc).`,
    );
    return 1;
  }
  const postgres = !quick && hasLocalPostgres();
  if (!quick && !postgres) {
    console.warn(
      "verify: PostgreSQL 16 and 17 binaries and the `age` CLI were not all found, so PostgreSQL-backed tests will skip. CI requires them.",
    );
  }
  const pnpm = process.env.npm_execpath?.includes("pnpm")
    ? [process.execPath, process.env.npm_execpath]
    : ["pnpm"];
  for (const [label, args] of verifySteps({ quick, postgres })) {
    console.log(`\nverify: ${label}`);
    const result = spawnSync(pnpm[0], [...pnpm.slice(1), "run", ...args], {
      stdio: "inherit",
    });
    if (result.status !== 0) {
      console.error(`\nverify: FAILED at "${label}".`);
      return result.status ?? 1;
    }
  }
  console.log(`\nverify: all ${quick ? "quick " : ""}checks passed.`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
