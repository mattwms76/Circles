import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const packet = fs.readFileSync(
  path.join(root, "operations/proposals/apply-0060-0062-approval.md"),
  "utf8",
);

test("the packet covers exactly the three prepared migrations that exist", () => {
  for (const file of [
    "0060_circles_fk_covering_indexes.sql",
    "0061_circles_validate_stream_host_fk.sql",
    "0062_circles_health_runs_force_rls.sql",
  ]) {
    assert.ok(
      fs.existsSync(path.join(root, "operations/migrations", file)),
      file,
    );
    assert.match(packet, new RegExp(file.replace(/\./g, "\\.")));
  }
});

test("the packet records what was applied and includes preflight checks and rollback", () => {
  assert.match(packet, /Status: APPLIED on 3 Dec 2026/);
  assert.match(packet, /0061 was applied as migration version 20261203122307/);
  assert.match(packet, /0062 was applied as migration version 20261203122330/);
  assert.match(packet, /0060 was not applied/);
  assert.match(packet, /orphan count must be `0`/);
  assert.match(packet, /relforcerowsecurity/);
  assert.match(packet, /NO FORCE ROW LEVEL SECURITY/);
  assert.match(packet, /not indisvalid/);
});

const retiredColumns = () =>
  new Set(
    [
      ...fs
        .readFileSync(
          path.join(
            root,
            "operations/migrations/0060_circles_fk_covering_indexes.sql",
          ),
          "utf8",
        )
        .matchAll(/^\s+\('(circles_\w+\.[\w"]+)', '(\w+)'\)/gm),
    ].map((m) => `${m[1]}.${m[2]}`.replace(/"/g, "")),
  );

test("retired 0060 checks the same 6 columns the packet lists", () => {
  const columns = retiredColumns();
  assert.equal(columns.size, 6);
  for (const column of columns) {
    const [schema, table, name] = column.split(".");
    assert.ok(packet.includes(name), column);
    assert.ok(packet.includes(table), column);
    assert.ok(schema.startsWith("circles_"), column);
  }
});

test("the orphan preflight query matches the one the 0061 migration enforces", () => {
  const migration = fs.readFileSync(
    path.join(
      root,
      "operations/migrations/0061_circles_validate_stream_host_fk.sql",
    ),
    "utf8",
  );
  assert.match(migration, /stream\."hostId" IS NOT NULL/);
  assert.match(packet, /s\."hostId" is not null/);
});

test("0060 only ever concerned foreign keys that 0055 does not cover", () => {
  const covered = new Set(
    [
      ...fs
        .readFileSync(
          path.join(
            root,
            "operations/migrations/0055_circles_fk_covering_indexes.sql",
          ),
          "utf8",
        )
        .matchAll(/ON (circles_\w+\.[\w"]+) \(("?\w+"?)\)/g),
    ].map((m) => `${m[1]}.${m[2]}`.replace(/"/g, "")),
  );
  assert.equal(covered.size, 18);
  for (const column of retiredColumns())
    assert.ok(!covered.has(column), column);
});

test("the packet checks that 0055 is in place and that no leading index already exists", () => {
  const migration = fs.readFileSync(
    path.join(
      root,
      "operations/migrations/0055_circles_fk_covering_indexes.sql",
    ),
    "utf8",
  );
  for (const name of [
    "account_suspensions_suspended_by_idx",
    "streams_host_id_idx",
    "safety_reports_subject_user_id_idx",
  ]) {
    assert.match(migration, new RegExp(`"${name}"`), name);
    assert.match(packet, new RegExp(`'${name}'`), name);
  }
  assert.match(packet, /a\.attnum = i\.indkey\[0\]/);
});
