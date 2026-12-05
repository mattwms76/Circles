#!/usr/bin/env node
/** Static source scope/attestation validator. No DB, network, env files or recovery keys. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { REQUIRED_PRIVATE_COLUMNS } from "../shared/database-mandatory-contract.mjs";
import {
  APPLICATION_POLICY_VARIANTS,
  REQUIRED_TABLE_DML,
} from "../shared/database-recovery-contract.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT = path.join(
  ROOT,
  "operations/recovery/current-feature-recovery-manifest.json",
);
const sha = (value) => createHash("sha256").update(value).digest("hex");
const plain = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
export function buildCurrentRecoveryManifest(sourceRoot = ROOT) {
  const files = [
    ...fs
      .readdirSync(path.join(sourceRoot, "drizzle"))
      .filter(
        (name) =>
          name.endsWith(".ts") &&
          (name.includes("schema") || name === "schema.ts"),
      )
      .map((name) => `drizzle/${name}`),
    "drizzle/postgres/0000_circles_app.sql",
    "drizzle/0005_content_space.sql",
    ...fs
      .readdirSync(path.join(sourceRoot, "operations/migrations"))
      .filter((name) => /^\d{4}.*\.sql$/.test(name))
      .sort()
      .map((name) => `operations/migrations/${name}`),
    "shared/database-recovery-contract.mjs",
    "shared/database-mandatory-contract.mjs",
    "shared/database-foundation-contract.mjs",
    "operations/recovery/foundation-catalog.json",
    "server/social-core.ts",
    "server/_core/database-contracts.ts",
    "scripts/recovery-ciphertext.mjs",
    "scripts/application-content-recovery.mjs",
    "scripts/lib/application-content-catalog.mjs",
    "scripts/lib/application-content-synthetic.mjs",
    "scripts/rehearse-application-content-recovery.mjs",
    "scripts/build-current-daily-health.mjs",
    "tests/fixtures/daily-health-2026-12-03.sql",
  ].sort();
  const source_files = files.map((filename) => ({
    path: filename,
    sha256: sha(fs.readFileSync(path.join(sourceRoot, filename))),
  }));
  const private_relations = Object.entries(REQUIRED_PRIVATE_COLUMNS).map(
    ([relation, columns]) => ({ relation, columns: [...columns] }),
  );
  const value = {
    format: "circles-current-feature-recovery-manifest-v1",
    source_base: "b22afaf8b0908afa7be2590e61d212f2cab58e0e",
    state: "source_contract_only_not_backup_or_rollout_evidence",
    private_relations,
    additional_durable_relations: [
      "circles_identity.provider_links",
      "circles_publish.devicePushTokens",
      "circles_media.socialUploadBudgets",
      "circles_media.socialUploadReservations",
      "circles_ops.health_runs",
      "circles_retention.holds",
      ...[
        "audit",
        "auth_subjects",
        "entity_state",
        "operators",
        "report_reviews",
        "sessions",
        "settings",
        "supabase_sessions",
      ].map((t) => `circles_admin.${t}`),
    ],
    recreate_empty: [
      "circles_app.applicationSessions",
      "circles_auth.oauth_pending_states",
      "circles_auth.google_flows",
      "circles_auth.google_handoffs",
      "circles_auth.google_deletion_proofs",
      "circles_admin.sessions",
      "circles_admin.supabase_sessions",
    ],
    provider_owned_exclusions: [
      "provider_auth_accounts",
      "provider_storage_versions_not_exported",
      "provider_live_rooms",
    ],
    encrypted_media: {
      format: "circles-all-account-ciphertext-v1",
      reference_projection_only: true,
      original_object_keys: true,
      both_dedicated_and_legacy_material_required_when_used: true,
      plaintext_output: false,
      full_database_archive: "separate_owner_approved_encrypted_archive",
    },
    application_content_recovery: {
      profile: "selected-current-feature-source-v1",
      tool_owned_synthetic_source_and_target: true,
      all_present_declared_durable_rows_and_sequences: true,
      original_ciphertext_keys: true,
      source_schema_first_restore: true,
      admitted_db14_and_0067_health_replay: true,
      full_original_operational_lineage: false,
      full_original_lineage_material_required: true,
    },
    runtime_dml: REQUIRED_TABLE_DML,
    exact_policy_sets: Object.fromEntries(
      Object.entries(APPLICATION_POLICY_VARIANTS).map(([name, rows]) => [
        name,
        { count: rows.length, sha256: sha(JSON.stringify(rows)) },
      ]),
    ),
    source_files,
    migration_inventory: source_files.filter(
      (file) =>
        file.path.endsWith(".sql") &&
        (file.path.startsWith("operations/migrations/") ||
          file.path.startsWith("drizzle/")),
    ),
    integration_rule:
      "Accept actual 0061-0067 deltas and genuine admitted DB-14 health/receipt replay; extend mandatory columns, DML, policies, sequences, auxiliary relations and fixtures together. Regeneration and selected-source recovery are not complete original-lineage rollout or restore assurance.",
  };
  return { ...value, contract_sha256: sha(JSON.stringify(value)) };
}
export function validateCurrentRecoveryManifest(
  manifest,
  { sourceRoot = ROOT } = {},
) {
  try {
    const expected = buildCurrentRecoveryManifest(sourceRoot);
    return {
      valid: JSON.stringify(manifest) === JSON.stringify(expected),
      contract_sha256: expected.contract_sha256,
      source_only: true,
    };
  } catch {
    return { valid: false, source_only: true };
  }
}
/** A shape-checked assertion is labelled owner-attested, never independently observed proof. */
export function validateCurrentRecoveryEvidence(
  evidence,
  manifest,
  { now = Date.now() } = {},
) {
  if (
    !plain(evidence) ||
    Object.keys(evidence).sort().join("|") !==
      [
        "format",
        "contract_sha256",
        "reviewed_at",
        "reviewer_ref",
        "archive_sha256",
        "backup_ref",
        "restore_ref",
        "relations",
        "checks",
      ]
        .sort()
        .join("|")
  )
    return { valid: false, assurance: "unverified" };
  const age = now - Date.parse(evidence.reviewed_at);
  const relations = [
    ...manifest.private_relations.map((row) => row.relation),
    ...manifest.additional_durable_relations,
  ].sort();
  const required = [
    "encrypted_archive",
    "scope_reviewed",
    "checksums_verified",
    "isolated_target",
    "no_production_writes",
    "exact_catalog_verified",
    "reference_integrity_verified",
    "media_key_integrity_verified",
    "oauth_recreated_empty",
  ];
  const valid =
    evidence.format === "circles-current-feature-recovery-evidence-v1" &&
    evidence.contract_sha256 === manifest.contract_sha256 &&
    Number.isFinite(age) &&
    age >= 0 &&
    age <= 48 * 60 * 60 * 1000 &&
    /^[0-9a-f]{64}$/.test(evidence.archive_sha256 ?? "") &&
    ["reviewer_ref", "backup_ref", "restore_ref"].every(
      (field) =>
        typeof evidence[field] === "string" &&
        /^evidence:\/\/[a-zA-Z0-9_./-]{1,200}$/.test(evidence[field]),
    ) &&
    Array.isArray(evidence.relations) &&
    JSON.stringify([...evidence.relations].sort()) ===
      JSON.stringify(relations) &&
    plain(evidence.checks) &&
    Object.keys(evidence.checks).length === required.length &&
    required.every((name) => evidence.checks[name] === true);
  return {
    valid,
    assurance: valid
      ? "owner_attested_not_independently_verified"
      : "unverified",
  };
}
function load(filename) {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024)
    throw new Error("invalid_input");
  return JSON.parse(fs.readFileSync(filename, "utf8"));
}
export function runCurrentRecoveryCli(argv = process.argv.slice(2)) {
  try {
    if (argv.length === 1 && argv[0] === "--write-source-manifest") {
      fs.writeFileSync(
        DEFAULT,
        JSON.stringify(buildCurrentRecoveryManifest(), null, 2) + "\n",
      );
      process.stdout.write(
        "Current source scope regenerated; backup/restore/rollout remains unverified.\n",
      );
      return 0;
    }
    if (argv.length && !(argv.length === 2 && argv[0] === "--evidence-file"))
      throw new Error("invalid_arguments");
    const manifest = load(DEFAULT);
    const report = validateCurrentRecoveryManifest(manifest);
    const evidence = argv.length
      ? validateCurrentRecoveryEvidence(load(argv[1]), manifest)
      : { valid: false, assurance: "not_supplied" };
    process.stdout.write(
      JSON.stringify({
        source_contract: report.valid ? "pass" : "fail",
        contract_sha256: report.contract_sha256,
        assurance: evidence.assurance,
        external_outcomes_verified: false,
      }) + "\n",
    );
    return report.valid && (!argv.length || evidence.valid) ? 0 : 1;
  } catch {
    process.stderr.write("current_recovery_contract_invalid\n");
    return 1;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  process.exitCode = runCurrentRecoveryCli();
