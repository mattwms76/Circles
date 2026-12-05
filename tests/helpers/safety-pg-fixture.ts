import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../drizzle/schema";
import * as activitySchema from "../../drizzle/activity-schema";
import * as liveSchema from "../../drizzle/live-schema";
import * as safetySchema from "../../drizzle/safety-schema";
import { replayLocalFixtureMigration } from "./migration-chain";

/**
 * Disposable loopback PostgreSQL for the Phase 1 safety tests. It never reads any environment
 * connection string and never talks to a remote database: it runs initdb in a temp directory.
 * Binaries come from CIRCLES_SAFETY_PG_BIN, then PostgreSQL 17, then 16. When none exist, the
 * suites that need it are skipped (like the repo's other PostgreSQL suites).
 */
const CANDIDATE_BINS = [
  process.env.CIRCLES_SAFETY_PG_BIN,
  "/usr/lib/postgresql/17/bin",
  "/usr/lib/postgresql/16/bin",
].filter((value): value is string => !!value);

export const SAFETY_PG_BIN = CANDIDATE_BINS.find(
  (bin) => existsSync(join(bin, "initdb")) && existsSync(join(bin, "postgres")),
);
export const hasSafetyPostgres = SAFETY_PG_BIN !== undefined;

/** Migrations applied, in order, to build the schema the safety code runs against. */
export const SAFETY_BASELINE_MIGRATIONS = [
  "drizzle/postgres/0000_circles_app.sql",
  "operations/migrations/0002_circles_auth_oauth_pending.sql",
  "operations/migrations/0014_circles_email_identity.sql",
  "operations/migrations/0004_circles_app_integrity.sql",
  "operations/migrations/0005_circles_message_trigger_least_privilege.sql",
  "operations/migrations/0006_circles_profile_onboarding.sql",
  "operations/migrations/0008_circles_home.sql",
  "operations/migrations/0010_circles_activity_inbox.sql",
  "operations/migrations/0012_circles_moderation.sql",
  "operations/migrations/0015_circles_publish_post_receipts.sql",
  "operations/migrations/0017_member_features.sql",
  "operations/migrations/0026_circles_inbox_snapshot.sql",
  "operations/migrations/0033_circles_stories.sql",
  "operations/migrations/0034_media_deletion_jobs.sql",
  "operations/migrations/0035_moderation_appeals.sql",
  "operations/migrations/0036_device_push_tokens.sql",
  "operations/migrations/0051_circles_push_installation_ownership.sql",
  "operations/migrations/0052_circles_live_mutes_and_schedules.sql",
  "operations/migrations/0053_circles_teen_graduation.sql",
  "operations/migrations/0037_circles_age_spaces.sql",
  "operations/migrations/0038_circles_dm_safety.sql",
  "operations/migrations/0039_circles_platform_safety.sql",
  "operations/migrations/0040_circles_account_deletion.sql",
  "operations/migrations/0041_circles_push_token_unification.sql",
  "operations/migrations/0042_circles_rate_limit_buckets.sql",
  "operations/migrations/0043_circles_activity_moderation_kinds.sql",
  "tests/fixtures/retention-0031-prerequisites.sql",
  "operations/migrations/0031_circles_live_history_policy.sql",
  "operations/migrations/0044_circles_deleted_live_hosts.sql",
  "operations/migrations/0045_circles_takedown_source.sql",
  "operations/migrations/0046_circles_block_cutoffs.sql",
  "operations/migrations/0047_circles_media_prefix.sql",
  "operations/migrations/0048_circles_reaction_kinds.sql",
  "operations/migrations/0049_circles_member_audit.sql",
  "operations/migrations/0050_circles_bans_and_shares.sql",
  "operations/migrations/0054_circles_runtime_sequence_grants_and_deny_policies.sql",
  "operations/migrations/0055_circles_fk_covering_indexes.sql",
  "operations/migrations/0056_circles_safety_report_attempts.sql",
  "operations/migrations/0057_circles_hot_path_indexes.sql",
  // Content space (#51): posts, uploads and stories record the age space they were made in.
  "drizzle/0005_content_space.sql",
  "operations/migrations/0058_circles_post_video_posters.sql",
  "operations/migrations/0059_circles_story_moderation.sql",
  "operations/migrations/0060_circles_removed_content_hold.sql",
];

export const FOUNDATION_SUCCESSOR_MIGRATIONS = [
  "operations/migrations/0061_circles_privacy_retention.sql",
  "operations/migrations/0062_circles_auth_age_erasure.sql",
  "operations/migrations/0063_circles_live_cleanup.sql",
  "operations/migrations/0064_circles_write_receipts.sql",
  "operations/migrations/0065_circles_categories_invites.sql",
  "operations/migrations/0066_circles_push_locale.sql",
];
export const SAFETY_FIXTURE_MIGRATIONS = [
  ...SAFETY_BASELINE_MIGRATIONS,
  ...FOUNDATION_SUCCESSOR_MIGRATIONS,
];

async function freePort(): Promise<number> {
  const listener = createServer();
  await new Promise<void>((resolve) =>
    listener.listen(0, "127.0.0.1", resolve),
  );
  const address = listener.address();
  if (!address || typeof address === "string")
    throw new Error("No fixture port");
  await new Promise<void>((resolve) => listener.close(() => resolve()));
  return address.port;
}

export async function startSafetyPostgres(
  migrations: readonly string[] = SAFETY_FIXTURE_MIGRATIONS,
) {
  if (!SAFETY_PG_BIN) throw new Error("PostgreSQL binaries are required");
  const bin = SAFETY_PG_BIN;
  const root = mkdtempSync(join(tmpdir(), "circles-safety-pg-"));
  const data = join(root, "data");
  mkdirSync(join(root, "socket"), { mode: 0o700 });
  const port = await freePort();
  let started = false;
  let pool: Pool | undefined;
  const stopCluster = () => {
    if (started && existsSync(join(data, "postmaster.pid"))) {
      try {
        execFileSync(
          join(bin, "pg_ctl"),
          ["-D", data, "-m", "immediate", "-w", "stop"],
          {
            timeout: 15_000,
            stdio: "pipe",
          },
        );
      } catch {
        // Fall through to directory removal; a dead postmaster leaves nothing to stop.
      }
    }
    started = false;
    rmSync(root, { recursive: true, force: true });
  };
  process.once("exit", stopCluster);
  const stop = async () => {
    try {
      await pool?.end();
    } finally {
      stopCluster();
      process.off("exit", stopCluster);
    }
  };
  try {
    execFileSync(
      join(bin, "initdb"),
      [
        "-D",
        data,
        "-A",
        "trust",
        "-U",
        "postgres",
        "--no-locale",
        "--encoding=UTF8",
      ],
      { timeout: 60_000, stdio: "pipe" },
    );
    started = true;
    execFileSync(
      join(bin, "pg_ctl"),
      [
        "-D",
        data,
        "-l",
        join(root, "postgres.log"),
        "-o",
        `-h 127.0.0.1 -p ${port} -c unix_socket_directories='' -c TimeZone=UTC -c statement_timeout=15000`,
        "-w",
        "start",
      ],
      { timeout: 60_000, stdio: "pipe" },
    );
    pool = new Pool({
      host: "127.0.0.1",
      port,
      user: "postgres",
      database: "postgres",
      max: 10,
      application_name: "circles-safety-fixture",
    });
    await pool.query(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE circles_admin_runtime; CREATE ROLE circles_admin_native_executor;",
    );
    // The disposable cluster stands in for the owner session that approves each migration.
    const owner = await pool.connect();
    try {
      for (const path of migrations)
        await replayLocalFixtureMigration(owner, path);
    } finally {
      owner.release();
    }
    const activePool = pool;
    // Application queries run as the restricted runtime role, exactly like production.
    const connect = async () => {
      const client = await activePool.connect();
      await client.query("SET ROLE circles_app_runtime");
      const release = client.release.bind(client);
      (client as unknown as { release: (destroy?: boolean) => void }).release =
        (destroy?: boolean) => {
          void client.query("RESET ROLE").then(
            () => release(destroy),
            () => release(true),
          );
        };
      return client;
    };
    const wrapped = new Proxy(activePool, {
      get(target, key) {
        if (key === "connect") return connect;
        if (key === "query")
          return async (...args: unknown[]) => {
            const client = await connect();
            try {
              return await (
                client.query as (...a: unknown[]) => Promise<unknown>
              ).apply(client, args);
            } finally {
              client.release();
            }
          };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const db = drizzle(wrapped, {
      schema: { ...schema, ...activitySchema, ...liveSchema, ...safetySchema },
    });
    return { pool: activePool, db, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
