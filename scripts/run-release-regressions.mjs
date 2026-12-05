#!/usr/bin/env node
/** Finite credential-free fixtures. No arbitrary command, remote DSN, provider or native actions. */
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const vitest = path.join(
  path.dirname(require.resolve("vitest/package.json")),
  "vitest.mjs",
);
const allowed = ["all", "current-http", "auth-provider", "recovery"];
const args = process.argv.slice(2);
if (
  args.length !== 2 ||
  args[0] !== "--suite" ||
  !allowed.includes(args[1]) ||
  process.version !== "v22.23.4"
) {
  process.stderr.write(
    "Use Node22.23.4: node scripts/run-release-regressions.mjs --suite all|current-http|auth-provider|recovery\n",
  );
  process.exit(2);
}
const suite = args[1];
const root = await fs.mkdtemp(
  path.join(os.tmpdir(), "circles-release-checks-"),
);
const output = path.join(ROOT, "artifacts", "release-regressions");
await fs.mkdir(output, { recursive: true, mode: 0o700 });
const environment = {
  PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
  HOME: path.join(root, "home"),
  TMPDIR: path.join(root, "tmp"),
  XDG_CACHE_HOME: path.join(root, "cache"),
  VITEST_FS_MODULE_CACHE_PATH: path.join(root, "vitest"),
  LANG: "C.UTF-8",
  LC_ALL: "C.UTF-8",
  CI: "1",
  NODE_ENV: "test",
  CIRCLES_REQUIRE_POSTGRES: "1",
  EXPO_NO_DOTENV: "1",
  CIRCLES_DISABLE_DOTENV: "1",
  EXPO_NO_TELEMETRY: "1",
  CIRCLES_AUTH_MODE: "oauth",
  CIRCLES_APP_ID: "circles-release-synthetic",
  JWT_SECRET:
    "synthetic-release-signing-material-never-a-provider-or-production-secret",
  EXPO_PUBLIC_API_BASE_URL: "http://localhost:3000",
  EXPO_PUBLIC_APP_ID: "circles-release-synthetic",
  EXPO_PUBLIC_OAUTH_PORTAL_URL: "https://oauth.synthetic.invalid",
  EXPO_PUBLIC_OAUTH_SERVER_URL: "https://oauth-api.synthetic.invalid",
};
for (const name of ["home", "tmp", "cache", "vitest"])
  await fs.mkdir(path.join(root, name), { mode: 0o700 });
const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: ROOT,
  env: environment,
  encoding: "utf8",
}).trim();
const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { cwd: ROOT, env: environment },
)
  .toString()
  .split("\0")
  .filter(Boolean);
const hash = createHash("sha256");
for (const file of [...new Set(files)].sort()) {
  hash.update(file).update("\0");
  hash.update(await fs.readFile(path.join(ROOT, file))).update("\0");
}
const ledger = {
  format: "circles-executed-synthetic-regressions-v1",
  sourceCommit,
  sourceTreeSha256: hash.digest("hex"),
  startedAt: new Date().toISOString(),
  node: process.version,
  suite,
  authority: "local-synthetic-only",
  providerDeviceStoreIndependentlyVerified: false,
  status: "running",
  steps: [],
};
const steps = [];
if (["all", "current-http"].includes(suite))
  steps.push([
    "current-http-pg16-pg17",
    [
      vitest,
      "run",
      "--config",
      "e2e/release-current.e2e.config.mjs",
      "--reporter=default",
      "--reporter=junit",
      `--outputFile=${path.join(output, "current-http.junit.xml")}`,
    ],
  ]);
if (["all", "auth-provider"].includes(suite))
  steps.push([
    "auth-provider-local-contracts",
    [
      vitest,
      "run",
      "tests/auth-lifecycle-pg.test.ts",
      "tests/google-provider-security.test.ts",
      "tests/google-provider-fixture-boundary.test.ts",
      "tests/google-client-fence.test.ts",
      "tests/foundation-integration-postgres.test.ts",
      "tests/phase-acceptance.test.ts",
      "tests/release-isolation.test.ts",
      "tests/source-formatting.test.ts",
      "tests/release-readiness.test.ts",
      "tests/account-export-coverage.test.ts",
      "tests/account-deletion-proof.render.test.tsx",
      "--maxWorkers=1",
      "--reporter=default",
      "--reporter=junit",
      `--outputFile=${path.join(output, "auth-provider.junit.xml")}`,
    ],
  ]);
if (["all", "recovery"].includes(suite)) {
  steps.push([
    "current-health-application-recovery-pg16-pg17",
    [
      vitest,
      "run",
      "--config",
      "vitest.application-content-recovery.config.mjs",
      "--maxWorkers=1",
      "--reporter=default",
      "--reporter=junit",
      `--outputFile=${path.join(output, "application-content-recovery.junit.xml")}`,
    ],
  ]);
  for (const major of [16, 17]) {
    steps.push([
      `current-recovery-pg${major}`,
      [
        "--import",
        "tsx",
        "scripts/rehearse-current-recovery.mjs",
        "--pg-major",
        String(major),
      ],
    ]);
    steps.push([
      `application-content-recovery-pg${major}`,
      [
        "--import",
        "tsx",
        "scripts/rehearse-application-content-recovery.mjs",
        "--pg-major",
        String(major),
      ],
    ]);
  }
}
try {
  for (const [name, command] of steps) {
    process.stdout.write(
      `Running ${name} in a stripped synthetic environment\n`,
    );
    const started = Date.now();
    const result = spawnSync(process.execPath, command, {
      cwd: ROOT,
      env: environment,
      timeout: 8 * 60 * 1000,
      maxBuffer: 16 * 1024 * 1024,
      encoding: "utf8",
    });
    await fs.writeFile(
      path.join(output, name + ".log"),
      (result.stdout ?? "") + (result.stderr ?? ""),
      { mode: 0o600 },
    );
    const passed = result.status === 0 && !result.error && !result.signal;
    ledger.steps.push({
      name,
      status: passed ? "passed" : "failed",
      durationMs: Date.now() - started,
      exitCode: result.status,
      fixtureCleanup: passed
        ? "suite-finalizers-completed"
        : "unverified-after-failure-or-timeout",
      evidenceRef: `artifacts/release-regressions/${name}.log`,
    });
    process.stdout.write(`${name}: ${passed ? "passed" : "failed"}\n`);
    if (!passed) {
      ledger.status = "failed";
      process.exitCode = 1;
      break;
    }
  }
  if (ledger.status === "running") ledger.status = "passed_synthetic_checks";
} finally {
  await fs.rm(root, { recursive: true, force: true });
  ledger.completedAt = new Date().toISOString();
  ledger.runnerCachesRemoved = true;
  await fs.writeFile(
    path.join(output, suite + ".evidence.json"),
    JSON.stringify(ledger, null, 2) + "\n",
    { mode: 0o600 },
  );
}
