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

test("the packet is not marked approved and includes preflight checks and rollback", () => {
  assert.match(packet, /Status: NOT APPROVED/);
  assert.match(packet, /orphan count must be `0`/);
  assert.match(packet, /relforcerowsecurity/);
  assert.match(packet, /NO FORCE ROW LEVEL SECURITY/);
  assert.match(packet, /not indisvalid/);
});

test("the packet names all 6 indexes that 0060 creates", () => {
  const migration = fs.readFileSync(
    path.join(
      root,
      "operations/migrations/0060_circles_fk_covering_indexes.sql",
    ),
    "utf8",
  );
  const names = [
    ...migration.matchAll(
      /^CREATE INDEX CONCURRENTLY IF NOT EXISTS "([^"]+)"/gm,
    ),
  ].map((m) => m[1]);
  assert.equal(names.length, 6);
  for (const name of names) assert.match(packet, new RegExp(`'${name}'`), name);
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

test("0060 skips every foreign key that 0055 already covers", () => {
  const indexColumns = (file, pattern) =>
    new Set(
      [
        ...fs
          .readFileSync(path.join(root, "operations/migrations", file), "utf8")
          .matchAll(pattern),
      ].map((m) => `${m[1]}.${m[2]}`.replace(/"/g, "")),
    );
  const covered = indexColumns(
    "0055_circles_fk_covering_indexes.sql",
    /ON (circles_\w+\.[\w"]+) \(("?\w+"?)\)/g,
  );
  const added = indexColumns(
    "0060_circles_fk_covering_indexes.sql",
    /^CREATE INDEX CONCURRENTLY IF NOT EXISTS "[^"]+" ON (circles_\w+\.[\w"]+) \(("?\w+"?)\)/gm,
  );
  assert.equal(covered.size, 18);
  assert.equal(added.size, 6);
  for (const column of added) assert.ok(!covered.has(column), column);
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
