import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Client } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { databaseSchema, type CirclesDatabase } from "../../server/db";
import {
  createRuntimeRolePool,
  type RuntimeRolePool,
} from "../../server/runtime-role-pool";
import { SAFETY_FIXTURE_MIGRATIONS } from "./safety-pg-fixture";
import { replayLocalFixtureMigration } from "./migration-chain";

// Actual complete application feature SQL through the accepted successors. The absent historical
// admin/provider/cron installation is NOT reconstructed as a fake passing full operational state.
// Health predecessors that exist in source are replayed unchanged, in feature/health order.
const pairedHealth: Record<string, string[]> = {
  "drizzle/postgres/0000_circles_app.sql": [
    "operations/migrations/0001_circles_ops_daily_migration_health.sql",
  ],
  "operations/migrations/0005_circles_message_trigger_least_privilege.sql": [
    "operations/migrations/0003_circles_ops_history_fallback.sql",
  ],
  "operations/migrations/0006_circles_profile_onboarding.sql": [
    "operations/migrations/0007_circles_ops_onboarding_health.sql",
  ],
  "operations/migrations/0008_circles_home.sql": [
    "operations/migrations/0009_circles_ops_circle_home_health.sql",
  ],
  "operations/migrations/0010_circles_activity_inbox.sql": [
    "operations/migrations/0011_circles_ops_activity_health.sql",
  ],
  "operations/migrations/0012_circles_moderation.sql": [
    "operations/migrations/0013_circles_ops_moderation_health.sql",
  ],
  "operations/migrations/0015_circles_publish_post_receipts.sql": [
    "operations/migrations/0018_force_rls_and_receipt_key.sql",
  ],
  "operations/migrations/0026_circles_inbox_snapshot.sql": [
    "operations/migrations/0027_circles_ops_inbox_snapshot_health.sql",
  ],
};
export const CURRENT_FEATURE_MIGRATIONS = SAFETY_FIXTURE_MIGRATIONS.flatMap(
  (file) => [file, ...(pairedHealth[file] ?? [])],
);
export const CURRENT_FEATURE_FIXTURE_LIMITS = Object.freeze([
  "Initial browser deny policies are a synthetic reconstruction of the reviewed private rollout.",
  "0030 prerequisite is the explicitly reduced source fixture; no pg_cron execution is claimed.",
  "0022 guarded historical candidate refuses the current 0015 integer receipt key; tested as refusal, not applied or silently rewritten.",
  "Historical admin/public/provider migration chain and current full health successor remain prerequisites.",
  "Not a full application archive restore, provider activation, production schema or native proof.",
]);

export async function withCurrentFeaturePostgres<T>(
  major: 16 | 17,
  operation: (fixture: {
    owner: Client;
    runtime: RuntimeRolePool;
    db: CirclesDatabase;
    major: 16 | 17;
    migrations: { path: string; sha256: string }[];
  }) => Promise<T>,
): Promise<T> {
  let fixtureError: unknown;
  try {
    const { withIsolatedContinuityPostgres } =
      await import("../../scripts/recovery-ciphertext.mjs");
    return await withIsolatedContinuityPostgres(
      major,
      async (owner: Client) => {
        try {
          await owner.query(
            "CREATE ROLE anon NOLOGIN NOBYPASSRLS; CREATE ROLE authenticated NOLOGIN NOBYPASSRLS; CREATE ROLE service_role NOLOGIN NOBYPASSRLS; CREATE ROLE circles_admin_runtime NOLOGIN NOBYPASSRLS; CREATE ROLE circles_admin_native_executor NOLOGIN NOBYPASSRLS",
          );
          const migrations = [];
          for (const file of CURRENT_FEATURE_MIGRATIONS) {
            await replayLocalFixtureMigration(owner, file);
            migrations.push({
              path: file,
              sha256: createHash("sha256")
                .update(readFileSync(file))
                .digest("hex"),
            });
          }
          // Exact known initial restrictive policy, outside deployed SQL: never normalize an existing
          // policy or add grants. This is fixture setup, not source migration/rollout evidence.
          for (const table of [
            "users",
            "profiles",
            "circles",
            "memberships",
            "posts",
            "reactions",
            "bookmarks",
            "comments",
            "conversations",
            "conversationParticipants",
            "messages",
            "follows",
            "reports",
            "socialUploads",
            "socialSeedMarkers",
            "_dataMigrations",
            "applicationSessions",
            "streams",
            "activeHostLeases",
            "liveViewers",
            "liveSignals",
            "liveChat",
          ]) {
            const existing = await owner.query(
              "SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid=pg_catalog.to_regclass($1) AND polname='circles_app_deny_anon_authenticated' LIMIT 1",
              [`circles_app.\"${table}\"`],
            );
            if (!existing.rows.length)
              await owner.query(
                `CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."${table}" AS RESTRICTIVE FOR ALL TO anon,authenticated USING(false) WITH CHECK(false)`,
              );
          }
          const config = (
            owner as unknown as {
              connectionParameters: { host: string; port: number };
            }
          ).connectionParameters;
          const runtime = createRuntimeRolePool({
            host: config.host,
            port: config.port,
            user: "postgres",
            database: "postgres",
            connectionTimeoutMillis: 5000,
            query_timeout: 15000,
            application_name: "circles-current-feature-synthetic-runtime",
          });
          try {
            await runtime.query("SELECT current_user LIMIT 1");
            const db: CirclesDatabase = drizzle(runtime, {
              schema: databaseSchema,
            });
            return await operation({ owner, runtime, db, major, migrations });
          } finally {
            await runtime.end();
          }
        } catch (error) {
          fixtureError = error;
          throw error;
        }
      },
    );
  } catch (error) {
    throw fixtureError ?? error;
  }
}
