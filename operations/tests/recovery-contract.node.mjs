import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as shared from "../../shared/database-recovery-contract.mjs";
import * as recovery from "../../scripts/recover-api.mjs";
import {
  REQUIRED_PRIVATE_COLUMNS,
  MANDATORY_COLUMNS_READINESS_SQL,
} from "../../shared/database-mandatory-contract.mjs";
import { withIsolatedContinuityPostgres } from "../../scripts/recovery-ciphertext.mjs";
import { replayFixtureMigration } from "../../scripts/lib/recovery-migration-replay.mjs";
import {
  buildCurrentRecoveryManifest,
  validateCurrentRecoveryManifest,
  validateCurrentRecoveryEvidence,
} from "../../scripts/check-current-recovery.mjs";
import { staticBuildEnvironmentIsSafe } from "../../scripts/check-static-build-env.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const tables = () =>
  shared.REQUIRED_APPLICATION_TABLES.map((table) => ({
    table_name: table,
    rls_enabled: true,
    ...Object.fromEntries(
      [
        "SELECT",
        "INSERT",
        "UPDATE",
        "DELETE",
        "TRUNCATE",
        "REFERENCES",
        "TRIGGER",
      ].map((p) => [
        `can_${p.toLowerCase()}`,
        shared.REQUIRED_TABLE_DML[table].includes(p),
      ]),
    ),
  }));

test("single-file recovery and shared API inventories remain equal", () => {
  assert.deepEqual(
    recovery.REQUIRED_APPLICATION_COLUMNS,
    shared.REQUIRED_APPLICATION_COLUMNS,
  );
  assert.deepEqual(
    recovery.REQUIRED_IDENTITY_SEQUENCES,
    shared.REQUIRED_IDENTITY_SEQUENCES,
  );
  assert.deepEqual(recovery.REQUIRED_TABLE_DML, shared.REQUIRED_TABLE_DML);
  assert.deepEqual(
    recovery.APPLICATION_POLICY_VARIANTS,
    shared.APPLICATION_POLICY_VARIANTS,
  );
});
test("correct append-only grants pass, accidental UPDATE/DELETE or unsafe privileges fail", () => {
  assert.equal(recovery.applicationTablesAreSecured(tables()), true);
  for (const table of [
    "circleMemberAudit",
    "safetyAdminActions",
    "safetyReportAttempts",
    "moderationActions",
    "userAgeRecords",
  ]) {
    for (const privilege of ["can_update", "can_delete"]) {
      const changed = tables();
      changed.find((row) => row.table_name === table)[privilege] = true;
      assert.equal(recovery.applicationTablesAreSecured(changed), false);
    }
  }
  const unsafe = tables();
  unsafe[0].can_truncate = true;
  assert.equal(recovery.applicationTablesAreSecured(unsafe), false);
  const duplicate = tables();
  duplicate[0] = duplicate[1];
  assert.equal(recovery.applicationTablesAreSecured(duplicate), false);
});
test("exact complete protective deny/admin/runtime sets pass and any policy drift fails", () => {
  const policies = structuredClone(
    shared.APPLICATION_POLICY_VARIANTS.current_full,
  );
  assert.equal(recovery.runtimePoliciesAreExact(policies), true);
  const deny = policies.findIndex(
    (p) => p.policy_name === "circles_app_deny_anon_authenticated",
  );
  for (const [field, value] of [
    ["policy_permissive", true],
    ["policy_roles", ["public"]],
    ["using_expression", "true"],
    ["with_check_expression", "true"],
  ]) {
    const changed = structuredClone(policies);
    changed[deny][field] = value;
    assert.equal(recovery.runtimePoliciesAreExact(changed), false);
  }
  assert.equal(
    recovery.runtimePoliciesAreExact(policies.filter((_, i) => i !== deny)),
    false,
  );
  assert.equal(
    recovery.runtimePoliciesAreExact([
      ...policies,
      { ...policies[0], policy_name: "unexpected_grant" },
    ]),
    false,
  );
});
test("actual PG16/17 mandatory-column predicate fails missing named schema despite unrelated high table count", async () => {
  for (const major of [16, 17])
    await withIsolatedContinuityPostgres(major, async (client) => {
      await client.query(
        "CREATE ROLE circles_app_runtime NOLOGIN NOINHERIT NOBYPASSRLS",
      );
      for (const schema of new Set(
        Object.keys(REQUIRED_PRIVATE_COLUMNS).map((r) => r.split(".")[0]),
      ))
        await client.query(
          `CREATE SCHEMA "${schema}"; GRANT USAGE ON SCHEMA "${schema}" TO circles_app_runtime`,
        );
      for (const [relation, columns] of Object.entries(
        REQUIRED_PRIVATE_COLUMNS,
      )) {
        const [schema, table] = relation.split(".");
        await client.query(
          `CREATE TABLE "${schema}"."${table}" (${columns.map((c) => `"${c}" text`).join(",")}); ALTER TABLE "${schema}"."${table}" ENABLE ROW LEVEL SECURITY; GRANT SELECT ON "${schema}"."${table}" TO circles_app_runtime`,
        );
      }
      const ready = async () => {
        await client.query("SET ROLE circles_app_runtime");
        try {
          return (
            await client.query(
              `SELECT ${MANDATORY_COLUMNS_READINESS_SQL} AS ready LIMIT 1`,
            )
          ).rows[0].ready;
        } finally {
          await client.query("RESET ROLE");
        }
      };
      assert.equal(await ready(), true);
      for (let i = 0; i < 40; i++)
        await client.query(
          `CREATE TABLE circles_app.unrelated_${i}(id integer); ALTER TABLE circles_app.unrelated_${i} ENABLE ROW LEVEL SECURITY; GRANT SELECT ON circles_app.unrelated_${i} TO circles_app_runtime`,
        );
      await client.query(
        'ALTER TABLE circles_app."circleMemberAudit" DROP COLUMN detail',
      );
      assert.equal(await ready(), false);
      await client.query(
        'ALTER TABLE circles_app."circleMemberAudit" ADD COLUMN detail text',
      );
      assert.equal(await ready(), true);
      await client.query("DROP TABLE circles_stories.stories");
      assert.equal(await ready(), false);
    });
});
test("actual selected baseline/age/audit/report/reaction SQL retains append-only permissions and all enum values", async () => {
  await withIsolatedContinuityPostgres(17, async (client) => {
    await client.query(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role",
    );
    const migrations = [
      "drizzle/postgres/0000_circles_app.sql",
      "operations/migrations/0004_circles_app_integrity.sql",
      "operations/migrations/0006_circles_profile_onboarding.sql",
      "operations/migrations/0008_circles_home.sql",
      "operations/migrations/0010_circles_activity_inbox.sql",
      "operations/migrations/0012_circles_moderation.sql",
      "operations/migrations/0037_circles_age_spaces.sql",
      "operations/migrations/0038_circles_dm_safety.sql",
      "operations/migrations/0039_circles_platform_safety.sql",
      "operations/migrations/0048_circles_reaction_kinds.sql",
      "operations/migrations/0049_circles_member_audit.sql",
      "operations/migrations/0056_circles_safety_report_attempts.sql",
    ];
    for (const filename of migrations) {
      try {
        await replayFixtureMigration(client, root, filename);
      } catch (error) {
        console.error(
          "fixture migration failure",
          filename,
          error.code ?? "unknown",
        );
        throw error;
      }
    }
    for (const table of [
      "circleMemberAudit",
      "userAgeRecords",
      "safetyReportAttempts",
      "safetyAdminActions",
      "moderationActions",
    ]) {
      const row = (
        await client.query({
          text: `SELECT has_table_privilege('circles_app_runtime',$1,'SELECT') AS sel,has_table_privilege('circles_app_runtime',$1,'INSERT') AS ins,has_table_privilege('circles_app_runtime',$1,'UPDATE') AS upd,has_table_privilege('circles_app_runtime',$1,'DELETE') AS del LIMIT 1`,
          values: [`circles_app."${table}"`],
        })
      ).rows[0];
      assert.deepEqual(row, { sel: true, ins: true, upd: false, del: false });
    }
    const enums = (
      await client.query(
        "SELECT enumlabel FROM pg_enum WHERE enumtypid='circles_app.reaction_type'::regtype ORDER BY enumsortorder LIMIT 10",
      )
    ).rows.map((row) => row.enumlabel);
    assert.deepEqual(enums, ["like", "love", "celebrate", "support"]);
  });
});
test("source recovery scope checks checksums; owner assertions cannot masquerade as observed recovery", () => {
  const manifest = buildCurrentRecoveryManifest();
  assert.equal(validateCurrentRecoveryManifest(manifest).valid, true);
  assert.equal(
    manifest.application_content_recovery.full_original_operational_lineage,
    false,
  );
  assert.equal(
    manifest.application_content_recovery.admitted_db14_and_0067_health_replay,
    true,
  );
  assert.ok(
    manifest.additional_durable_relations.includes("circles_retention.holds"),
  );
  assert.ok(
    manifest.recreate_empty.includes("circles_app.applicationSessions"),
  );
  assert.ok(
    manifest.source_files.some(
      (file) => file.path === "scripts/application-content-recovery.mjs",
    ),
  );
  assert.ok(
    manifest.migration_inventory.some(
      (file) =>
        file.path ===
        "operations/migrations/0067_circles_ops_current_health.sql",
    ),
  );
  assert.ok(
    !manifest.migration_inventory.some((file) =>
      file.path.startsWith("tests/"),
    ),
  );
  const drift = structuredClone(manifest);
  drift.private_relations.pop();
  assert.equal(validateCurrentRecoveryManifest(drift).valid, false);
  const evidence = {
    format: "circles-current-feature-recovery-evidence-v1",
    contract_sha256: manifest.contract_sha256,
    reviewed_at: new Date().toISOString(),
    reviewer_ref: "evidence://synthetic/reviewer",
    archive_sha256: "a".repeat(64),
    backup_ref: "evidence://synthetic/backup",
    restore_ref: "evidence://synthetic/restore",
    relations: [
      ...manifest.private_relations.map((r) => r.relation),
      ...manifest.additional_durable_relations,
    ],
    checks: Object.fromEntries(
      [
        "encrypted_archive",
        "scope_reviewed",
        "checksums_verified",
        "isolated_target",
        "no_production_writes",
        "exact_catalog_verified",
        "reference_integrity_verified",
        "media_key_integrity_verified",
        "oauth_recreated_empty",
      ].map((n) => [n, true]),
    ),
  };
  assert.equal(
    validateCurrentRecoveryEvidence(evidence, manifest).assurance,
    "owner_attested_not_independently_verified",
  );
  evidence.relations.pop();
  assert.equal(
    validateCurrentRecoveryEvidence(evidence, manifest).valid,
    false,
  );
});
test("static build cannot run with server credentials and does not modify native identifiers", () => {
  assert.equal(
    staticBuildEnvironmentIsSafe({
      EXPO_PUBLIC_API_BASE_URL: "https://synthetic.example.test",
    }),
    true,
  );
  for (const name of [
    "CIRCLES_SESSION_SECRET",
    "CIRCLES_MEDIA_ENCRYPTION_KEY",
    "SUPABASE_DATABASE_URL",
    "DATABASE_URL",
    "LIVEKIT_API_SECRET",
  ])
    assert.equal(staticBuildEnvironmentIsSafe({ [name]: "synthetic" }), false);
  const docker = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
  assert.match(docker, /127\.0\.0\.1:3000\/api\/ready/);
  assert.match(docker, /body\.ok !== true/);
  assert.match(docker, /AbortSignal\.timeout\(3500\)/);
  const unit = fs.readFileSync(
    path.join(root, "operations/supervision/circles-api.service.example"),
    "utf8",
  );
  assert.match(unit, /ProtectSystem=strict/);
  assert.match(unit, /KillMode=control-group/);
  assert.match(unit, /PORT=3000/);
});
