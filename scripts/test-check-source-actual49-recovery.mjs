import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  DEFAULT_INVENTORY,
  inspectSourceRecovery,
  loadSourceInventory,
  runCli,
  validateSourceInventory,
} from "./check-source-actual49-recovery.mjs";

const inventory = loadSourceInventory();

test("finite integration seam includes exact identity revocation and optional old hold descriptors", () => {
  assert.equal(inventory.finiteOperationalOverlayStates, 64);
  const identity = inventory.optionalAdminSourceOverlays.find(
    (overlay) => overlay.id === "ADMIN0012",
  );
  assert.deepEqual(identity.columnRevocations, [
    {
      table: "users",
      column: "openId",
      entry: ["postgres", "circles_admin_runtime", "SELECT", false],
    },
  ]);
  assert.equal(identity.markerFunction.owner, "postgres");
  assert.equal(identity.markerFunction.securityDefiner, true);
  assert.deepEqual(identity.markerFunction.config, ["search_path=pg_catalog"]);
  const hold = inventory.optionalAdminSourceOverlays.find(
    (overlay) => overlay.id === "OLDHOLD001",
  );
  assert.equal(hold.policies.length, 2);
  assert.equal(hold.grants.length, 4);
  assert.equal(
    hold.sourceSha256,
    "db60a56f839a97c4ecccc22f1318f720260703c3d6f15c620d98c34d6fab4c25",
  );
});

test("historical actual49 metadata preserves62 tables/39sequences but is not approved-product source coverage", () => {
  const result = validateSourceInventory(inventory);
  assert.equal(result.valid, false);
  assert.deepEqual(result.errors, ["source_file_hash_mismatch"]);
  assert.deepEqual(result.counts, {
    appTables: 49,
    sourcePrivateTables: 62,
    sequences: 39,
    excludedHistories: 4,
    sourceSqlExecuted: 59,
  });
});

test("source inventory passing cannot attest backup, provider, auth invalidation or native readiness", () => {
  const result = inspectSourceRecovery();
  assert.equal(result.status, "SOURCE_ACTUAL49_INVENTORY_FAIL");
  assert.deepEqual(result.errors, ["source_file_hash_mismatch"]);
  assert.equal(result.sourceInventoryValid, false);
  for (const key of [
    "fullExternalPlatformEquivalent",
    "backupVerified",
    "dumpRestoreExecuted",
    "rowAndSequenceContinuityVerified",
    "sessionOAuthInvalidationExecuted",
    "providerStorageContinuityVerified",
    "nativeAcceptanceVerified",
    "historicalManifestsAreCurrentCoverage",
  ])
    assert.equal(result[key], false, key);
  assert.equal(result.currentManagedReceipt, null);
});

for (const [name, mutate] of [
  ["missing current safety table", (value) => value.exactCatalog.tables.pop()],
  [
    "unexpected private field",
    (value) =>
      value.exactCatalog.tables[0].columns.push({ name: "unreviewed" }),
  ],
  [
    "weakened FORCE RLS",
    (value) => {
      value.exactCatalog.tables[0].rls_forced = false;
    },
  ],
  ["missing sequence", (value) => value.sequenceInventory.pop()],
  ["missing refused history", (value) => value.unsupportedBoundaries.pop()],
  [
    "invented external equivalence",
    (value) => {
      value.fullExternalPlatformEquivalent = true;
    },
  ],
  [
    "invented managed receipt",
    (value) => {
      value.currentManagedReceipt = "fabricated";
    },
  ],
  [
    "historical manifest repin",
    (value) => {
      value.historicalManifestIsCurrentCoverage = true;
    },
  ],
  [
    "partial optional overlay",
    (value) => value.optionalAdminSourceOverlays[0].policies.pop(),
  ],
  [
    "identity revocation omitted",
    (value) => value.optionalAdminSourceOverlays[4].columnRevocations.pop(),
  ],
  [
    "identity marker body altered",
    (value) => {
      value.optionalAdminSourceOverlays[4].markerFunction.source = "SELECT 1";
    },
  ],
  [
    "identity marker grant expanded",
    (value) =>
      value.optionalAdminSourceOverlays[4].markerFunction.acl.push([
        "postgres",
        "PUBLIC",
        "EXECUTE",
        false,
      ]),
  ],
  [
    "partial old hold grant set",
    (value) => value.optionalAdminSourceOverlays[5].grants.pop(),
  ],
  [
    "old hold policy body altered",
    (value) => {
      value.optionalAdminSourceOverlays[5].policies[0].qual = "false";
    },
  ],
  [
    "sequence continuity claimed",
    (value) => {
      value.dumpRestoreActuallyRun = true;
    },
  ],
]) {
  test(`refuses ${name}`, () => {
    const modified = structuredClone(inventory);
    mutate(modified);
    const result = validateSourceInventory(modified);
    assert.equal(result.valid, false);
    // A stale source alone must not make these closed-inventory mutations
    // vacuously pass: each must independently violate the immutable contract.
    assert.ok(result.errors.includes("closed_successor_inventory_mismatch"));
  });
}

test("historical DB12 manifest is refused as actual49 coverage", () => {
  const old = JSON.parse(
    fs.readFileSync(
      "operations/recovery/database-recovery-manifest.json",
      "utf8",
    ),
  );
  const result = validateSourceInventory(old);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("closed_successor_inventory_mismatch"));
});

test("missing source root cannot pass current coverage", () => {
  const result = validateSourceInventory(inventory, {
    sourceRoot: "/missing-source-actual49",
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("source_root_unavailable"));
});

test("bounded input refuses symbolic links, oversized files and invalid JSON with owned cleanup", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "circles-actual49-check-"));
  try {
    const link = path.join(dir, "inventory-link.json");
    fs.symlinkSync(DEFAULT_INVENTORY, link);
    assert.throws(() => loadSourceInventory(link));
    const oversized = path.join(dir, "oversized.json");
    fs.writeFileSync(oversized, "x".repeat(2 * 1024 * 1024 + 1));
    assert.throws(() => loadSourceInventory(oversized));
    const malformed = path.join(dir, "malformed.json");
    fs.writeFileSync(malformed, "{not-json}");
    assert.throws(() => loadSourceInventory(malformed));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(fs.existsSync(dir), false);
});

test("no old external attestation or target flags are accepted", () => {
  for (const argv of [
    ["--evidence", "old.json"],
    ["--require-evidence"],
    ["--database-url", "redacted"],
    ["--inventory"],
    ["--apply"],
  ])
    assert.throws(() => runCli(argv, () => {}));
});

test("CLI emits only closed source status and help does not access a target", () => {
  let output;
  assert.equal(
    runCli([], (value) => {
      output = value;
    }),
    1,
  );
  assert.equal(JSON.parse(output).sourceInventoryValid, false);
  assert.deepEqual(JSON.parse(output).errors, ["source_file_hash_mismatch"]);
  assert.equal(
    runCli(["--help"], () => {}),
    0,
  );
});
