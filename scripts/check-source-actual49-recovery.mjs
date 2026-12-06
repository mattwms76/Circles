#!/usr/bin/env node
/** Local source inventory checking only; no DB, provider, backup or credential access. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  INVENTORY_CANONICAL_SHA256,
  SOURCE_FILE_SHA256,
} from "./source-actual49-recovery-pins.mjs";

export const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const DEFAULT_INVENTORY = path.join(
  PROJECT_ROOT,
  "operations/recovery/source-actual49-recovery-inventory.json",
);
const MAX_INPUT_BYTES = 2 * 1024 * 1024;
const FORMAT = "circles-source-actual49-recovery-inventory-v1";

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(",")}}`;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function readBounded(filename) {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_INPUT_BYTES)
    throw new Error("source_inventory_file_refused");
  return fs.readFileSync(filename);
}

export function loadSourceInventory(filename = DEFAULT_INVENTORY) {
  return JSON.parse(readBounded(filename).toString("utf8"));
}

/** Closed inventory and exact source hashes, not a claim that migrations are installed. */
export function validateSourceInventory(
  inventory,
  { sourceRoot = PROJECT_ROOT } = {},
) {
  const errors = [];
  if (
    inventory?.format !== FORMAT ||
    inventory?.state !==
      "dirty-local-successor-source-inventory-not-restoration-acceptance" ||
    sha256(canonical(inventory ?? null)) !== INVENTORY_CANONICAL_SHA256
  )
    errors.push("closed_successor_inventory_mismatch");
  if (
    inventory?.fullExternalPlatformEquivalent !== false ||
    inventory?.dumpRestoreActuallyRun !== false ||
    inventory?.productionRowsIncluded !== false ||
    inventory?.candidateCommit !== null ||
    inventory?.currentManagedReceipt !== null ||
    inventory?.historicalManifestIsCurrentCoverage !== false
  )
    errors.push("successor_evidence_boundary_mismatch");
  let root;
  try {
    root = fs.realpathSync(sourceRoot);
  } catch {
    errors.push("source_root_unavailable");
  }
  if (root) {
    for (const [relative, expected] of Object.entries(SOURCE_FILE_SHA256)) {
      try {
        const filename = path.resolve(root, relative);
        if (
          !filename.startsWith(`${root}${path.sep}`) ||
          !fs.realpathSync(filename).startsWith(`${root}${path.sep}`) ||
          sha256(readBounded(filename)) !== expected
        )
          errors.push("source_file_hash_mismatch");
      } catch {
        errors.push("source_file_unavailable");
      }
    }
  }
  const tables = inventory?.exactCatalog?.tables;
  const appTables = Array.isArray(tables)
    ? tables.filter((table) => table.table_schema === "circles_app")
    : [];
  if (
    appTables.length !== 49 ||
    tables?.length !== 62 ||
    appTables.some((table) => !table.rls_enabled || !table.rls_forced) ||
    inventory?.sequenceInventory?.length !== 39 ||
    inventory?.unsupportedBoundaries?.length !== 4
  )
    errors.push("actual49_source_inventory_shape_mismatch");
  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)].sort(),
    counts: {
      appTables: appTables.length,
      sourcePrivateTables: Array.isArray(tables) ? tables.length : 0,
      sequences: inventory?.sequenceInventory?.length ?? 0,
      excludedHistories: inventory?.unsupportedBoundaries?.length ?? 0,
      sourceSqlExecuted: 59,
    },
  };
}

export function inspectSourceRecovery({
  inventoryPath = DEFAULT_INVENTORY,
  sourceRoot = PROJECT_ROOT,
} = {}) {
  const inventory = loadSourceInventory(inventoryPath);
  const source = validateSourceInventory(inventory, { sourceRoot });
  return {
    format: "circles-source-actual49-recovery-check-v1",
    status: source.valid
      ? "SOURCE_ACTUAL49_INVENTORY_PASS_RECOVERY_UNEXECUTED"
      : "SOURCE_ACTUAL49_INVENTORY_FAIL",
    sourceInventoryValid: source.valid,
    counts: source.counts,
    errors: source.errors,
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
      "Checks the dirty local successor inventory and exact unchanged baseline SQL bytes, not an installed target or current deployment.",
      "Four original source histories remain explicitly excluded/refused; no external UUID legacy baseline or SCRAM verifier is fabricated.",
      "Complete reviewed app-side Admin overlays are catalog allowances only; parent exact native capability acceptance is separate.",
      "No backup, dump/restore, auth invalidation, sequence continuity, provider, storage, account, device or native operation was executed.",
      "Historical DB12/CBA06 manifests and attestations are not current actual49 recovery coverage.",
    ],
  };
}

export function runCli(argv = process.argv.slice(2), output = console.log) {
  if (argv.length === 1 && argv[0] === "--help") {
    output(
      "Usage: node scripts/check-source-actual49-recovery.mjs [--inventory FILE]\nClosed local successor inventory only; no evidence attestation can activate recovery or platform equivalence.",
    );
    return 0;
  }
  if (
    argv.length !== 0 &&
    (argv.length !== 2 || argv[0] !== "--inventory" || !argv[1])
  )
    throw new Error("source_inventory_cli_refused");
  const report = inspectSourceRecovery(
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
        status: "SOURCE_ACTUAL49_CHECKER_REFUSED",
        valid: false,
      }),
    );
    process.exitCode = 1;
  }
}
