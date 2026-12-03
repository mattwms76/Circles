import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const packet = read(
  "operations/proposals/apply-0063-health-contract-approval.md",
);
const migration = read(
  "operations/migrations/0063_circles_ops_health_contract_refresh.sql",
);
const rollback = read(
  "operations/proposals/0063-rollback-run_daily_migration_health.sql",
);

const pinned = (name) => {
  const match = migration.match(
    new RegExp(`${name} constant text := '([0-9a-f]{32})'`),
  );
  assert.ok(match, name);
  return match[1];
};

test("the packet records the approved apply and names the migration and rollback files", () => {
  assert.match(
    packet,
    /Status: APPLIED on 3 Dec 2026, with the owner's approval, as migration version 20261203133355/,
  );
  assert.match(packet, /0063_circles_ops_health_contract_refresh\.sql/);
  assert.match(packet, /0063-rollback-run_daily_migration_health\.sql/);
  assert.match(
    migration,
    /^-- APPLIED live on 3 Dec 2026 as migration version 20261203133355,/,
  );
});

test("the packet quotes the same before and after body hashes the migration pins", () => {
  const before = pinned("v_expected_before_md5");
  const after = pinned("v_expected_after_md5");
  assert.notEqual(before, after);
  assert.match(packet, new RegExp(before));
  assert.match(packet, new RegExp(after));
  assert.match(rollback, new RegExp(before));
});

test("the packet's anchor count matches the migration", () => {
  const anchors = [...migration.matchAll(/^ {2}v_old_\d+ constant text/gm)];
  const stated = packet.match(/Every one of its (\d+) anchors/);
  assert.ok(stated);
  assert.equal(Number(stated[1]), anchors.length);
});

test("the migration is owner-gated and preserves function metadata", () => {
  assert.match(migration, /circles\.dbpolicy_approval/);
  assert.match(migration, /DBPOLICY_OWNER_APPROVED_V1/);
  assert.match(migration, /session_user/);
  assert.match(migration, /prosecdef IS DISTINCT FROM/);
  assert.match(migration, /proacl IS DISTINCT FROM/);
  assert.match(migration, /proconfig IS DISTINCT FROM/);
});

test("the rollback restores the function by CREATE OR REPLACE in one transaction", () => {
  assert.match(rollback, /DBPOLICY_OWNER_APPROVED_V1/);
  assert.match(
    rollback,
    /CREATE OR REPLACE FUNCTION circles_ops\.run_daily_migration_health\(\)/,
  );
  assert.match(rollback, /^BEGIN;$/m);
  assert.match(rollback, /^COMMIT;\s*$/m);
  assert.match(rollback, /SECURITY DEFINER/);
  assert.match(rollback, /SET search_path TO 'pg_catalog'/);
});

test("the packet has read-only preflight, verification and stop conditions", () => {
  for (const heading of [
    "## Preflight (read-only",
    "## Apply",
    "## Verification",
    "## Rollback",
    "## Stop conditions",
    "## Known gap",
  ]) {
    assert.ok(packet.includes(heading), heading);
  }
  assert.match(
    packet,
    /'circles_ops\.run_daily_migration_health\(\)'::regprocedure/,
  );
  assert.match(packet, /from cron\.job where jobid = 7/);
  assert.match(packet, /\/api\/ready/);
});
