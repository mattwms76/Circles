#!/usr/bin/env node
/** Read-only local SOURCE checking. Never accepts a DSN, evidence attestation or restore command. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  APPROVED_INVENTORY_CANONICAL_SHA256,
  APPROVED_SOURCE_FILE_SHA256,
  APPROVED_SUPPORTED_COHORTS,
} from "./approved-products-recovery-pins.mjs";

export const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const ADMIN_ROOT = path.resolve(PROJECT_ROOT, "../Circles-Admin");
export const DEFAULT_INVENTORY = path.join(
  PROJECT_ROOT,
  "operations/recovery/approved-products-recovery-inventory.json",
);
const MAX_INPUT_BYTES = 4 * 1024 * 1024;
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(",")}}`;
}
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
function readBounded(filename) {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_INPUT_BYTES)
    throw new Error("approved_source_file_refused");
  return fs.readFileSync(filename);
}
export function loadApprovedProductsInventory(filename = DEFAULT_INVENTORY) {
  return JSON.parse(readBounded(filename).toString("utf8"));
}
export function validateApprovedProductsInventory(
  inventory,
  { sourceRoot = PROJECT_ROOT, adminRoot = ADMIN_ROOT } = {},
) {
  const errors = [];
  if (
    inventory?.format !== "circles-approved-products-recovery-inventory-v1" ||
    inventory?.state !==
      "dirty-local-approved-products-source-inventory-not-restoration-acceptance" ||
    sha256(canonical(inventory ?? null)) !== APPROVED_INVENTORY_CANONICAL_SHA256
  )
    errors.push("closed_approved_inventory_mismatch");
  if (
    inventory?.fullExternalPlatformEquivalent !== false ||
    inventory?.dumpRestoreActuallyRun !== false ||
    inventory?.productionRowsIncluded !== false ||
    inventory?.candidateCommit !== null ||
    inventory?.currentManagedReceipt !== null ||
    inventory?.historicalManifestIsCurrentCoverage !== false
  )
    errors.push("approved_evidence_boundary_mismatch");
  const roots = { Circles: sourceRoot, "Circles-Admin": adminRoot };
  for (const [repository, sources] of Object.entries(
    APPROVED_SOURCE_FILE_SHA256,
  )) {
    let root;
    try {
      root = fs.realpathSync(roots[repository]);
    } catch {
      errors.push("approved_source_root_unavailable");
      continue;
    }
    for (const [relative, expected] of Object.entries(sources)) {
      try {
        const filename = path.resolve(root, relative);
        if (
          !filename.startsWith(`${root}${path.sep}`) ||
          !fs.realpathSync(filename).startsWith(`${root}${path.sep}`) ||
          sha256(readBounded(filename)) !== expected
        )
          errors.push("approved_source_hash_mismatch");
      } catch {
        errors.push("approved_source_file_unavailable");
      }
    }
  }
  const cohorts = inventory?.cohorts;
  if (
    !cohorts ||
    Object.keys(cohorts).sort().join(",") !==
      [...APPROVED_SUPPORTED_COHORTS].sort().join(",") ||
    inventory?.finiteWholeInstallerCohorts?.length !==
      APPROVED_SUPPORTED_COHORTS.length ||
    inventory?.unsupportedBoundaries?.length !== 4
  )
    errors.push("approved_whole_cohort_shape_mismatch");
  const counts = {};
  for (const name of APPROVED_SUPPORTED_COHORTS) {
    const cohort = cohorts?.[name];
    const appTables = Array.isArray(cohort?.exactTables?.tables)
      ? cohort.exactTables.tables.filter(
          (table) => table.table_schema === "circles_app",
        )
      : [];
    const appColumns = appTables.reduce(
      (sum, table) => sum + (table.columns?.length ?? 0),
      0,
    );
    if (
      appTables.length !== 49 ||
      appColumns !== 322 ||
      appTables.some((table) => !table.rls_enabled || !table.rls_forced) ||
      cohort?.counts?.appTables !== 49 ||
      cohort?.counts?.appColumns !== 322 ||
      !Array.isArray(cohort?.catalog?.memberships) ||
      !Array.isArray(cohort?.catalog?.functions)
    )
      errors.push("approved_catalog_shape_mismatch");
    counts[name] = {
      appTables: appTables.length,
      appColumns,
      privateTables: cohort?.exactTables?.tables?.length ?? 0,
      sequences: cohort?.catalog?.sequences?.length ?? 0,
    };
  }
  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)].sort(),
    counts,
  };
}
export function inspectApprovedProductsRecovery({
  inventoryPath = DEFAULT_INVENTORY,
  sourceRoot = PROJECT_ROOT,
  adminRoot = ADMIN_ROOT,
} = {}) {
  const inventory = loadApprovedProductsInventory(inventoryPath);
  const source = validateApprovedProductsInventory(inventory, {
    sourceRoot,
    adminRoot,
  });
  return {
    format: "circles-approved-products-recovery-check-v1",
    status: source.valid
      ? "APPROVED_PRODUCTS_SOURCE_INVENTORY_PASS_RECOVERY_UNEXECUTED"
      : "APPROVED_PRODUCTS_SOURCE_INVENTORY_FAIL",
    sourceInventoryValid: source.valid,
    counts: source.counts,
    errors: source.errors,
    requestedOperationalCoverageComplete:
      source.valid && APPROVED_SUPPORTED_COHORTS.length === 2,
    blockedWholeInstallerCohorts: inventory.blockedWholeInstallerCohorts,
    fullExternalPlatformEquivalent: false,
    backupVerified: false,
    dumpRestoreExecuted: false,
    rowAndSequenceContinuityVerified: false,
    sessionOAuthInvalidationExecuted: false,
    providerStorageContinuityVerified: false,
    nativeAcceptanceVerified: false,
    currentManagedReceipt: null,
    historicalManifestsAreCurrentCoverage: false,
    limitations: [
      "Checks exact new local source bytes and only actually successful installer-derived catalog cohorts; blocked cohorts are not accepted.",
      "Four unchanged unsupported histories remain excluded; no UUID legacy source or SCRAM verifier is fabricated.",
      "New0063 is metadata/ACL readiness only, not current actor, MFA, provider or native capability admission.",
      "No backup/restore, row/sequence continuity, credential invalidation, provider/storage, account/device, deployment or native operation was executed.",
      "Old0061, current49 recovery and historical manifests are preserved and are not approved-products recovery acceptance.",
    ],
  };
}
export function runCli(argv = process.argv.slice(2), output = console.log) {
  if (argv.length === 1 && argv[0] === "--help") {
    output(
      "Usage: node scripts/check-approved-products-recovery.mjs [--inventory FILE]\nClosed local source checking only; no target, DSN, attestation or recovery activation.",
    );
    return 0;
  }
  if (
    argv.length !== 0 &&
    (argv.length !== 2 || argv[0] !== "--inventory" || !argv[1])
  )
    throw new Error("approved_inventory_cli_refused");
  const report = inspectApprovedProductsRecovery(
    argv.length ? { inventoryPath: argv[1] } : {},
  );
  output(JSON.stringify(report));
  return report.sourceInventoryValid ? 0 : 1;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    process.exitCode = runCli();
  } catch {
    console.log(
      JSON.stringify({
        status: "APPROVED_PRODUCTS_CHECKER_REFUSED",
        valid: false,
      }),
    );
    process.exitCode = 1;
  }
}
