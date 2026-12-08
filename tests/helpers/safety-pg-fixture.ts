import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool, type PoolClient } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../drizzle/schema";
import * as activitySchema from "../../drizzle/activity-schema";
import * as liveSchema from "../../drizzle/live-schema";
import * as safetySchema from "../../drizzle/safety-schema";
import {
  safetySourceSql,
  type SafetySourceCohort,
} from "./safety-source-cohort";
import {
  fixturePostgresEnvironment,
  installApprovedProductsFixture,
} from "./approved-products-source-fixture";

/**
 * Disposable loopback PostgreSQL only; never reads a connection string or real credentials.
 * Strict-hold consumers explicitly choose an immutable actual-source cohort. The historical
 * narrow default remains for unrelated migration-focused tests (e.g. pre-0048 reaction kinds).
 * CIRCLES_REQUIRE_POSTGRES=1 refuses missing tools rather than silently skipping DB coverage.
 */
const CANDIDATE_BINS = [
  process.env.CIRCLES_SAFETY_PG_BIN,
  "/usr/lib/postgresql/17/bin",
  "/usr/lib/postgresql/16/bin",
].filter((value): value is string => !!value);

export const SAFETY_PG_BIN = CANDIDATE_BINS.find(
  (bin) =>
    existsSync(join(bin, "initdb")) &&
    existsSync(join(bin, "postgres")) &&
    existsSync(join(bin, "pg_ctl")) &&
    existsSync(join(bin, "psql")),
);
export const hasSafetyPostgres = SAFETY_PG_BIN !== undefined;
if (process.env.CIRCLES_REQUIRE_POSTGRES === "1" && !hasSafetyPostgres)
  throw new Error("Strict safety fixtures require actual PostgreSQL tools");

/** Historical narrow migration-test cohort, not certification of the strict hold capability. */
export const SAFETY_FIXTURE_MIGRATIONS = [
  "drizzle/postgres/0000_circles_app.sql",
  "operations/migrations/0004_circles_app_integrity.sql",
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
  "tests/fixtures/live-host-restrict-0031.sql",
  "operations/migrations/0044_circles_deleted_live_hosts.sql",
  "operations/migrations/0045_circles_takedown_source.sql",
  "operations/migrations/0046_circles_block_cutoffs.sql",
  "operations/migrations/0047_circles_media_prefix.sql",
  // Preserve pre-0048 migration testing in the narrow cohort. Actual-source
  // cohorts replay 0048 unchanged with psql, outside an implicit batch transaction.
  "operations/migrations/0049_circles_member_audit.sql",
  "operations/migrations/0050_circles_bans_and_shares.sql",
  "operations/migrations/0054_circles_runtime_sequence_grants_and_deny_policies.sql",
  "operations/migrations/0055_circles_fk_covering_indexes.sql",
  "operations/migrations/0056_circles_safety_report_attempts.sql",
  "operations/migrations/0057_circles_hot_path_indexes.sql",
  "drizzle/0005_content_space.sql",
  "operations/migrations/0058_circles_post_video_posters.sql",
  "operations/migrations/0059_circles_story_moderation.sql",
  "operations/migrations/0060_circles_removed_content_hold.sql",
];

export async function startSafetyPostgres(
  cohort: readonly string[] | SafetySourceCohort = SAFETY_FIXTURE_MIGRATIONS,
) {
  if (!SAFETY_PG_BIN) throw new Error("PostgreSQL binaries are required");
  const bin = SAFETY_PG_BIN;
  // Verify immutable input before allocating resources. A source cohort needs no sibling checkout.
  const sourceSql = typeof cohort === "string" ? safetySourceSql(cohort) : null;
  const approved =
    cohort === "approved-products-with-old-hold" ||
    cohort === "approved-products-without-old-hold";
  const bootstrapUser = sourceSql === null ? "postgres" : "fixture_superuser";
  const root = mkdtempSync(join(tmpdir(), "circles-safety-pg-"));
  const data = join(root, "data");
  const socket = join(root, "socket");
  mkdirSync(socket, { mode: 0o700 });
  writeFileSync(join(root, ".fixture-owned"), `${process.pid}\n${data}\n`, {
    mode: 0o600,
  });
  const pgEnv = fixturePostgresEnvironment(bin);
  // Every cluster has a unique private socket directory; no TCP listener/port reservation is needed.
  const port = 55561;
  let startupAttempted = false;
  let pool: Pool | undefined;
  const borrowed = new Set<PoolClient>();
  const ownedPostmasters = () =>
    readdirSync("/proc").filter((pid) => {
      if (!/^\d+$/.test(pid)) return false;
      try {
        const command = readFileSync(`/proc/${pid}/cmdline`, "utf8").split(
          "\0",
        );
        return (
          command[0] === join(bin, "postgres") &&
          realpathSync(`/proc/${pid}/exe`) ===
            realpathSync(join(bin, "postgres")) &&
          command.some(
            (arg, index) => arg === "-D" && command[index + 1] === data,
          )
        );
      } catch {
        return false; // Process exited during inspection.
      }
    });
  const stopCluster = () => {
    if (startupAttempted) {
      const pidfile = join(data, "postmaster.pid");
      const owned = ownedPostmasters();
      if (existsSync(pidfile)) {
        const lines = readFileSync(pidfile, "utf8").split("\n");
        if (
          readFileSync(join(root, ".fixture-owned"), "utf8") !==
            `${process.pid}\n${data}\n` ||
          lines[1] !== data ||
          lines[3] !== String(port) ||
          lines[4] !== socket ||
          !owned.includes(lines[0]!)
        )
          throw new Error(
            `Safety fixture PID ownership unconfirmed; retained ${root}`,
          );
        execFileSync(
          join(bin, "pg_ctl"),
          ["-D", data, "-m", "immediate", "-w", "stop"],
          { env: pgEnv, timeout: 15_000, stdio: "pipe" },
        );
      } else if (owned.length > 0) {
        throw new Error(
          `Safety fixture startup/shutdown unconfirmed; retained ${root}`,
        );
      }
      if (ownedPostmasters().length > 0 || existsSync(pidfile))
        throw new Error(
          `Safety fixture shutdown unconfirmed; retained ${root}`,
        );
    }
    // Never erase a live/unconfirmed owned cluster, including after a failed assertion.
    rmSync(root, { recursive: true, force: true });
    startupAttempted = false;
    process.off("exit", emergencyStop);
    process.off("SIGTERM", onTerminate);
    process.off("SIGINT", onTerminate);
  };
  const emergencyStop = () => {
    try {
      stopCluster();
    } catch {
      console.error(`Owned safety fixture cleanup failed; retained ${root}`);
    }
  };
  const onTerminate = () => {
    emergencyStop();
    process.exit(143);
  };
  process.once("exit", emergencyStop);
  process.once("SIGTERM", onTerminate);
  process.once("SIGINT", onTerminate);
  let stopping: Promise<void> | undefined;
  const stop = () => {
    stopping ??= (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // pg.Pool.end() otherwise waits forever for a client leaked by a failed assertion.
        // These are exclusively this fixture's checked-out clients, not shared connections.
        for (const client of [...borrowed]) client.release(true);
        await Promise.race([
          pool?.end(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("Safety fixture pool teardown timed out")),
              5_000,
            );
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
        stopCluster();
      }
    })();
    return stopping;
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
        bootstrapUser,
        "--no-locale",
        "--encoding=UTF8",
      ],
      { env: pgEnv, timeout: 60_000, stdio: "pipe" },
    );
    // Own the attempt before pg_ctl acknowledgement, which may fail after startup.
    startupAttempted = true;
    execFileSync(
      join(bin, "pg_ctl"),
      [
        "-D",
        data,
        "-l",
        join(root, "postgres.log"),
        "-o",
        `-h '' -p ${port} -k ${socket} -c TimeZone=UTC -c statement_timeout=15000 -c deadlock_timeout=100ms`,
        "-w",
        "start",
      ],
      { env: pgEnv, timeout: 60_000, stdio: "pipe" },
    );
    pool = new Pool({
      host: socket,
      port,
      user: bootstrapUser,
      password: "",
      database: "postgres",
      max: 10,
      application_name: "circles-safety-fixture",
      connectionTimeoutMillis: 3_000,
    });
    pool.on("acquire", (client) => borrowed.add(client));
    pool.on("release", (_error, client) => borrowed.delete(client));
    const identity = (
      await pool.query(
        "select current_setting('server_version') as version, current_setting('data_directory') as directory limit 1",
      )
    ).rows[0] as { version: string; directory: string };
    const reportedVersion = identity.version.trim();
    if (!/^(16|17)\./.test(reportedVersion) || identity.directory !== data)
      throw new Error("Safety fixture PostgreSQL version/ownership mismatch");
    // PGDG reports "17.11 (Ubuntu 17.11-…)". The fixture contract stays 17.11.
    const postgres1711 = /^17\.11(?:$| )/.test(reportedVersion);
    if (approved && !postgres1711)
      throw new Error(
        "Current approved product fixtures require PostgreSQL17.11, not legacy PG16 proof",
      );
    if (sourceSql !== null) {
      // Same explicit synthetic platform owner bootstrap used by the verified source drill.
      // Original migration owner/privilege guards remain unchanged and actually execute.
      await pool.query(
        "CREATE ROLE postgres LOGIN NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS; ALTER DATABASE postgres OWNER TO postgres;",
      );
      // psql executes original source statement boundaries, including committed enum additions.
      // Ignore inherited pg service/password configuration; target only this newly created cluster.
      const sourcePath = join(root, "unchanged-source.sql");
      writeFileSync(sourcePath, sourceSql, { mode: 0o600 });
      execFileSync(
        join(bin, "psql"),
        [
          "-X",
          "-v",
          "ON_ERROR_STOP=1",
          "-h",
          socket,
          "-p",
          String(port),
          "-U",
          "postgres",
          "-d",
          "postgres",
          "-f",
          sourcePath,
        ],
        {
          timeout: 90_000,
          maxBuffer: 8 * 1024 * 1024,
          stdio: "pipe",
          env: pgEnv,
        },
      );
    } else {
      await pool.query(
        "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;",
      );
      const approval =
        "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n";
      for (const path of cohort as readonly string[])
        await pool.query(approval + readFileSync(path, "utf8"));
    }
    const installation =
      approved && typeof cohort === "string"
        ? await installApprovedProductsFixture({
            cohort,
            pool,
            bin,
            root,
            socket,
            port,
          })
        : null;
    const activePool = pool;
    const trace: string[] = [];
    let afterQuery: (
      text: string,
      values: readonly unknown[],
    ) => Promise<void> = async () => undefined;
    // Application SQL remains real and restricted; only getDb acquisition is a test seam.
    const connect = async () => {
      const client = await activePool.connect();
      try {
        await client.query("SET ROLE circles_app_runtime");
      } catch (error) {
        client.release(true);
        throw error;
      }
      const release = client.release.bind(client);
      let released = false;
      return new Proxy(client, {
        get(target, key) {
          if (key === "query")
            return async (...args: unknown[]) => {
              const input = args[0] as string | { text: string };
              const text = typeof input === "string" ? input : input.text;
              trace.push(text);
              const result = await (
                target.query as (...a: unknown[]) => Promise<unknown>
              ).apply(target, args);
              await afterQuery(text, Array.isArray(args[1]) ? args[1] : []);
              return result;
            };
          if (key === "release")
            return (destroy?: boolean) => {
              if (released || !borrowed.has(client)) return;
              released = true;
              void client.query("RESET ROLE").then(
                () => {
                  if (borrowed.has(client)) release(destroy);
                },
                () => {
                  if (borrowed.has(client)) release(true);
                },
              );
            };
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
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
    return {
      pool: activePool,
      db,
      stop,
      root,
      version: postgres1711 ? "17.11" : reportedVersion,
      cohort,
      installation,
      trace,
      setAfterQuery(hook: typeof afterQuery) {
        afterQuery = hook;
      },
      async begin(): Promise<PoolClient> {
        const client = await activePool.connect();
        await client.query("BEGIN");
        return client;
      },
      async ownerQuery(text: string) {
        // Actual session_user/current_user postgres for unchanged owner-approved installer guards.
        // This fixture's saved postgres is NONSUPERUSER BYPASSRLS in source cohorts; app stays NOLOGIN.
        const owner = new Pool({
          host: socket,
          port,
          user: "postgres",
          password: "",
          database: "postgres",
          max: 1,
          connectionTimeoutMillis: 3_000,
          query_timeout: 45_000,
        });
        try {
          return await owner.query(text);
        } finally {
          await owner.end();
        }
      },
    };
  } catch (error) {
    try {
      await stop();
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Safety fixture setup and cleanup failed",
      );
    }
    // Exact failed-allocation identity for concurrent cleanup tests; contains no credentials.
    if (error instanceof Error) Object.assign(error, { fixtureRoot: root });
    throw error;
  }
}
