#!/usr/bin/env node
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  DEFAULT_INVENTORY,
  loadApprovedProductsInventory,
  validateApprovedProductsInventory,
  inspectApprovedProductsRecovery,
  runCli,
} from "./check-approved-products-recovery.mjs";

const fresh = () => structuredClone(loadApprovedProductsInventory());
test("actual new source inventory passes only source checking and reports only actual finite cohorts", () => {
  const result = inspectApprovedProductsRecovery();
  assert.equal(
    result.status,
    "APPROVED_PRODUCTS_SOURCE_INVENTORY_PASS_RECOVERY_UNEXECUTED",
  );
  assert.equal(result.sourceInventoryValid, true);
  assert.equal(
    Object.keys(result.counts).length,
    fresh().finiteWholeInstallerCohorts.length,
  );
  assert.equal(
    result.requestedOperationalCoverageComplete,
    fresh().finiteWholeInstallerCohorts.length === 2,
  );
  for (const count of Object.values(result.counts)) {
    assert.equal(count.appTables, 49);
    assert.equal(count.appColumns, 322);
    assert.equal(count.sequences, 39);
  }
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
    assert.equal(result[key], false);
  assert.equal(result.currentManagedReceipt, null);
});
for (const [label, change] of [
  [
    "extra-field",
    (v) => {
      v.fabricatedReceipt = "success";
    },
  ],
  [
    "invented-managed-receipt",
    (v) => {
      v.currentManagedReceipt = "success";
    },
  ],
  [
    "restore-claim",
    (v) => {
      v.dumpRestoreActuallyRun = true;
    },
  ],
  [
    "external-platform-claim",
    (v) => {
      v.fullExternalPlatformEquivalent = true;
    },
  ],
  [
    "production-rows",
    (v) => {
      v.productionRowsIncluded = true;
    },
  ],
  [
    "historical-current-coverage",
    (v) => {
      v.historicalManifestIsCurrentCoverage = true;
    },
  ],
  [
    "unknown-cohort",
    (v) => {
      v.cohorts.unreviewed = v.cohorts["with-old-hold"];
    },
  ],
  [
    "missing-cohort",
    (v) => {
      delete v.cohorts["with-old-hold"];
    },
  ],
  [
    "field-default-drift",
    (v) => {
      const t = v.cohorts["with-old-hold"].exactTables.tables.find(
        (t) => t.table_schema === "circles_app" && t.table_name === "users",
      );
      t.columns.find((c) => c.name === "operatorVerified").default = "true";
    },
  ],
  [
    "missing-pause",
    (v) => {
      const t = v.cohorts["with-old-hold"].exactTables.tables.find(
        (t) => t.table_schema === "circles_app" && t.table_name === "circles",
      );
      t.columns = t.columns.filter((c) => c.name !== "paused");
    },
  ],
  [
    "force-off",
    (v) => {
      v.cohorts["with-old-hold"].exactTables.tables.find(
        (t) => t.table_schema === "circles_app",
      ).rls_forced = false;
    },
  ],
  [
    "native-helper-body-drift",
    (v) => {
      v.cohorts["with-old-hold"].catalog.functions.find(
        (f) => f.name === "native_circle_set_paused",
      ).bodySha256 = "0".repeat(64);
    },
  ],
  [
    "grantor-drift",
    (v) => {
      v.cohorts["with-old-hold"].catalog.memberships[0][2] = "unapproved";
    },
  ],
  [
    "handoff-origin-drift",
    (v) => {
      const t = v.cohorts["with-old-hold"].exactTables.tables.find(
        (t) =>
          t.table_schema === "circles_admin" &&
          t.table_name === "review_handoffs",
      );
      t.columns.find((c) => c.name === "claim_origin").default = "'self'::text";
    },
  ],
]) {
  test(`closed inventory refuses ${label}`, () => {
    const inventory = fresh();
    change(inventory);
    const result = validateApprovedProductsInventory(inventory);
    assert.equal(result.valid, false);
    assert.ok(result.errors.includes("closed_approved_inventory_mismatch"));
  });
}
test("unavailable or untrusted source roots fail instead of attesting a target", () => {
  const result = validateApprovedProductsInventory(fresh(), {
    sourceRoot: "/nonexistent",
    adminRoot: "/nonexistent",
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("approved_source_root_unavailable"));
});
for (const args of [
  ["--dsn", "postgres://forbidden"],
  ["--receipt", "success"],
  ["--restore"],
  ["--inventory"],
  ["--inventory", "a", "extra"],
  ["--help", "extra"],
]) {
  test(`CLI refuses unsupported inputs ${args[0]}`, () =>
    assert.throws(
      () => runCli(args, () => {}),
      /approved_inventory_cli_refused/,
    ));
}
test("bounded input rejects symlinks, oversized input and malformed JSON without any network operation", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "circles-approved-inventory-"),
  );
  try {
    const symlink = path.join(root, "link.json");
    fs.symlinkSync(DEFAULT_INVENTORY, symlink);
    assert.throws(
      () => loadApprovedProductsInventory(symlink),
      /approved_source_file_refused/,
    );
    const large = path.join(root, "large.json");
    fs.writeFileSync(large, Buffer.alloc(4 * 1024 * 1024 + 1));
    assert.throws(
      () => loadApprovedProductsInventory(large),
      /approved_source_file_refused/,
    );
    const bad = path.join(root, "bad.json");
    fs.writeFileSync(bad, "{bad");
    assert.throws(() => loadApprovedProductsInventory(bad));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("help is explicit source-only and ordinary CLI emits no acceptance fields set true", () => {
  const messages = [];
  assert.equal(
    runCli(["--help"], (message) => messages.push(message)),
    0,
  );
  assert.match(messages[0], /source checking only/);
  assert.equal(
    runCli([], (message) => messages.push(message)),
    0,
  );
  const report = JSON.parse(messages[1]);
  assert.equal(report.dumpRestoreExecuted, false);
  assert.equal(report.nativeAcceptanceVerified, false);
});
