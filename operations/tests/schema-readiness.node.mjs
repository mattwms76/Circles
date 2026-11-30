import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const requirements = JSON.parse(
  fs.readFileSync(
    path.join(root, "deployment/schema-requirements.json"),
    "utf8",
  ),
);
const script = path.join(root, "scripts/check-schema-readiness.mjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "schema-readiness-"));

function catalogFile(rows) {
  const file = path.join(
    dir,
    `catalog-${Math.random().toString(36).slice(2)}.json`,
  );
  fs.writeFileSync(file, JSON.stringify(rows));
  return file;
}
function run(args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
}
const allRequiredRows = requirements.requirements.flatMap((r) =>
  r.columns.map((c) => ({
    table_schema: c.schema,
    table_name: c.table,
    column_name: c.column,
  })),
);

test("the declared columns are exactly the columns migration 0051 adds", () => {
  const migration = fs.readFileSync(
    path.join(
      root,
      "operations/migrations",
      requirements.requirements[0].migration,
    ),
    "utf8",
  );
  for (const column of requirements.requirements[0].columns) {
    assert.match(
      migration,
      new RegExp(`ADD COLUMN IF NOT EXISTS "${column.column}"`),
    );
  }
});

test("every devicePushTokens column the server writes is declared", () => {
  const server = fs.readFileSync(
    path.join(root, "server/push-notifications.ts"),
    "utf8",
  );
  const declared = new Set(
    requirements.requirements.flatMap((r) => r.columns.map((c) => c.column)),
  );
  for (const column of ["installationSecretHash", "pushEnabled"]) {
    assert.ok(declared.has(column), `${column} must be declared`);
    assert.match(server, new RegExp(`\\b${column}\\b`));
  }
});

test("exits ready when every required column is present", () => {
  const result = run(["--catalog", catalogFile(allRequiredRows)]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /ready\s+push-installation-ownership/);
});

test("blocks with the exact missing column when migration 0051 is not applied", () => {
  const withoutPushColumns = allRequiredRows.filter(
    (r) => r.column_name !== "pushEnabled",
  );
  const result = run(["--catalog", catalogFile(withoutPushColumns)]);
  assert.equal(result.status, 1);
  assert.match(
    result.stdout,
    /missing circles_app\.devicePushTokens\.pushEnabled/,
  );
});

test("refuses with prerequisites exit when no catalog is supplied or it is malformed", () => {
  assert.equal(run([]).status, 2);
  assert.equal(run(["--catalog", path.join(dir, "absent.json")]).status, 2);
  const bad = path.join(dir, "bad.json");
  fs.writeFileSync(bad, JSON.stringify([{ table_name: "x" }]));
  assert.equal(run(["--catalog", bad]).status, 2);
});

test("the readiness script runs under npm and is wired into the release gate", () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  );
  assert.equal(
    pkg.scripts["check:schema"],
    "node scripts/check-schema-readiness.mjs",
  );
  execFileSync(process.execPath, ["--check", script]);
});
