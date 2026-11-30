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
  path.join(root, "operations/proposals/apply-0052-0054-approval.md"),
  "utf8",
);

test("the packet covers exactly the three prepared migrations that exist", () => {
  for (const file of [
    "0052_circles_fk_covering_indexes.sql",
    "0053_circles_validate_stream_host_fk.sql",
    "0054_circles_health_runs_force_rls.sql",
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

test("the packet names all 16 indexes that 0052 creates", () => {
  const migration = fs.readFileSync(
    path.join(
      root,
      "operations/migrations/0052_circles_fk_covering_indexes.sql",
    ),
    "utf8",
  );
  const names = [
    ...migration.matchAll(
      /^CREATE INDEX CONCURRENTLY IF NOT EXISTS "([^"]+)"/gm,
    ),
  ].map((m) => m[1]);
  assert.equal(names.length, 16);
  for (const name of names) assert.match(packet, new RegExp(`'${name}'`), name);
});

test("the orphan preflight query matches the one the 0053 migration enforces", () => {
  const migration = fs.readFileSync(
    path.join(
      root,
      "operations/migrations/0053_circles_validate_stream_host_fk.sql",
    ),
    "utf8",
  );
  assert.match(migration, /stream\."hostId" IS NOT NULL/);
  assert.match(packet, /s\."hostId" is not null/);
});
