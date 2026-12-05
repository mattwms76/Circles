import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { Pool, type PoolClient } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../drizzle/schema";
import * as activitySchema from "../../drizzle/activity-schema";

// Dedicated reduced invite/category drill, not a full retention/recovery schema.
// CI uses the system PostgreSQL 16; CIRCLES_INVITES_PG_BIN/_MAJOR (or the older
// CIRCLES_POSTGRES_BIN_DIR) let a developer point at another installation, with a
// last-resort path search for local runs.
const envBinDir = globalThis.process?.env?.CIRCLES_INVITES_PG_BIN;
const BIN =
  envBinDir ??
  ["/usr/lib/postgresql/16/bin"].find((dir) =>
    existsSync(join(dir, "initdb")),
  ) ??
  "/usr/lib/postgresql/16/bin";
const EXPECTED_MAJOR =
  globalThis.process?.env?.CIRCLES_INVITES_PG_MAJOR ?? "16";
export const hasCircleInvitesPostgres = existsSync(join(BIN, "initdb"));
export type SqlHook = (
  sql: string,
  values: readonly unknown[],
) => Promise<void>;

export async function startCircleInvitesPostgresFixture() {
  if (!hasCircleInvitesPostgres)
    throw new Error("PostgreSQL 16 binaries are required");
  const root = mkdtempSync(join(tmpdir(), "circles-invites-pg-"));
  const data = join(root, "data");
  const sockets = join(root, "socket");
  mkdirSync(sockets, { mode: 0o700 });
  const listener = createServer();
  await new Promise<void>((resolve) =>
    listener.listen(0, "127.0.0.1", resolve),
  );
  const address = listener.address();
  if (!address || typeof address === "string")
    throw new Error("No fixture port");
  const port = address.port;
  await new Promise<void>((resolve) => listener.close(() => resolve()));
  let startupAttempted = false;
  let pool: Pool | undefined;
  const ownedPostmasters = () =>
    readdirSync("/proc").filter((pid) => {
      if (!/^\d+$/.test(pid)) return false;
      try {
        const command = readFileSync(`/proc/${pid}/cmdline`, "utf8").split(
          "\0",
        );
        return (
          command[0] === join(BIN, "postgres") &&
          command.some(
            (arg, index) => arg === "-D" && command[index + 1] === data,
          )
        );
      } catch {
        return false; // Process exited before inspection.
      }
    });
  const cleanupCluster = () => {
    if (startupAttempted) {
      const pidfile = join(data, "postmaster.pid");
      const owned = ownedPostmasters();
      if (existsSync(pidfile)) {
        const lines = readFileSync(pidfile, "utf8").split("\n");
        if (lines[1] !== data || !owned.includes(lines[0]!)) {
          throw new Error(
            `Fixture PID ownership is unconfirmed; retained ${root}`,
          );
        }
        execFileSync(
          join(BIN, "pg_ctl"),
          ["-D", data, "-m", "immediate", "-w", "stop"],
          { timeout: 15_000, stdio: "pipe" },
        );
      } else if (owned.length > 0) {
        throw new Error(
          `Fixture startup/shutdown is unconfirmed; retained ${root}`,
        );
      }
      if (ownedPostmasters().length > 0 || existsSync(pidfile)) {
        throw new Error(`Fixture shutdown is unconfirmed; retained ${root}`);
      }
    }
    rmSync(root, { recursive: true, force: true });
    startupAttempted = false;
    process.off("exit", emergencyStop);
    process.off("SIGTERM", onTerminate);
    process.off("SIGINT", onTerminate);
  };
  const emergencyStop = () => {
    try {
      cleanupCluster();
    } catch {
      // Preserve the data directory/PID/logs and remaining handlers for retry.
      console.error(
        `Owned PostgreSQL fixture cleanup failed; retained ${root}`,
      );
    }
  };
  const onTerminate = () => {
    emergencyStop();
    process.exit(143);
  };
  process.once("exit", emergencyStop);
  process.once("SIGTERM", onTerminate);
  process.once("SIGINT", onTerminate);
  const stop = async () => {
    try {
      await pool?.end();
    } finally {
      cleanupCluster();
    }
  };
  try {
    execFileSync(
      join(BIN, "initdb"),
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
      { timeout: 30_000, stdio: "pipe" },
    );
    // pg_ctl can fail after postmaster starts. Cleanup owns the attempt before
    // acknowledgement, then verifies the freshly owned data/PID/process tuple.
    startupAttempted = true;
    execFileSync(
      join(BIN, "pg_ctl"),
      [
        "-D",
        data,
        "-l",
        join(root, "postgres.log"),
        "-o",
        `-h 127.0.0.1 -p ${port} -c unix_socket_directories='' -c deadlock_timeout=100ms -c statement_timeout=8000`,
        "-w",
        "start",
      ],
      { timeout: 30_000, stdio: "pipe" },
    );
    pool = new Pool({
      host: "127.0.0.1",
      port,
      user: "postgres",
      database: "postgres",
      max: 12,
      application_name: "circles-invites-fixture",
      connectionTimeoutMillis: 3_000,
    });
    const version = (
      await pool.query(
        "select current_setting('server_version') as version limit 1",
      )
    ).rows[0].version as string;
    if (!version.startsWith(`${EXPECTED_MAJOR}.`))
      throw new Error(`Fixture is not PostgreSQL ${EXPECTED_MAJOR}`);
    await pool.query(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;",
    );
    // The disposable cluster stands in for the owner session that approves each migration.
    const approval =
      "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n";
    for (const path of [
      "drizzle/postgres/0000_circles_app.sql",
      "operations/migrations/0004_circles_app_integrity.sql",
      "operations/migrations/0006_circles_profile_onboarding.sql",
      "operations/migrations/0008_circles_home.sql",
      "operations/migrations/0010_circles_activity_inbox.sql",
      "operations/migrations/0026_circles_inbox_snapshot.sql",
      // The age/suspension access check runs before every social query, so the
      // age, safety and moderation tables it reads must exist too.
      "operations/migrations/0012_circles_moderation.sql",
      "operations/migrations/0015_circles_publish_post_receipts.sql",
      "operations/migrations/0017_member_features.sql",
      "operations/migrations/0033_circles_stories.sql",
      // 0047 rewrites the stories media constraint to the /media/ prefix. Without
      // it the stories readiness contract never matches, so any code path that
      // consults story references throws instead of running.
      "operations/migrations/0047_circles_media_prefix.sql",
      "operations/migrations/0034_media_deletion_jobs.sql",
      "operations/migrations/0035_moderation_appeals.sql",
      "operations/migrations/0036_device_push_tokens.sql",
      "operations/migrations/0051_circles_push_installation_ownership.sql",
      "operations/migrations/0037_circles_age_spaces.sql",
      "operations/migrations/0038_circles_dm_safety.sql",
      "operations/migrations/0039_circles_platform_safety.sql",
      "operations/migrations/0040_circles_account_deletion.sql",
      "operations/migrations/0041_circles_push_token_unification.sql",
      "operations/migrations/0042_circles_rate_limit_buckets.sql",
      "operations/migrations/0043_circles_activity_moderation_kinds.sql",
      "operations/migrations/0044_circles_deleted_live_hosts.sql",
      "operations/migrations/0045_circles_takedown_source.sql",
      "operations/migrations/0046_circles_block_cutoffs.sql",
      "operations/migrations/0047_circles_media_prefix.sql",
      "operations/migrations/0049_circles_member_audit.sql",
      "operations/migrations/0050_circles_bans_and_shares.sql",
      "drizzle/0005_content_space.sql",
    ])
      await pool.query(approval + readFileSync(path, "utf8"));
    // Execute the actual enum migration with independent statements, respecting commit boundaries.
    const reactionSql = readFileSync(
      "operations/migrations/0048_circles_reaction_kinds.sql",
      "utf8",
    );
    const reactionStart = reactionSql.indexOf(
      "ALTER TYPE circles_app.reaction_type ADD VALUE",
    );
    await pool.query(approval + reactionSql.slice(0, reactionStart));
    for (const statement of reactionSql
      .slice(reactionStart)
      .split(";")
      .filter((value) => value.trim())) {
      await pool.query(statement);
    }
    // These suites predate the age gate and insert bare users. Give every fixture
    // user an accepted adult age record and every circle the adult space so the gate lets the social code run.
    await pool.query(`
      CREATE FUNCTION public.fixture_adult_age_record() RETURNS trigger LANGUAGE plpgsql AS $fn$
      BEGIN
        INSERT INTO circles_app."userAgeRecords"
          ("userId","dateOfBirth",status,"verificationMethod","verificationStatus")
        VALUES (NEW.id,'1990-01-01','accepted','self_declared','self_declared')
        ON CONFLICT DO NOTHING;
        RETURN NEW;
      END
      $fn$;
      CREATE TRIGGER fixture_adult_age_record AFTER INSERT ON circles_app.users
        FOR EACH ROW EXECUTE FUNCTION public.fixture_adult_age_record();
      CREATE FUNCTION public.fixture_adult_space() RETURNS trigger LANGUAGE plpgsql AS $fn$
      BEGIN
        NEW.space := COALESCE(NEW.space, 'adult');
        RETURN NEW;
      END
      $fn$;
      CREATE TRIGGER fixture_adult_space BEFORE INSERT ON circles_app.circles
        FOR EACH ROW EXECUTE FUNCTION public.fixture_adult_space();
    `);
    const activePool = pool;
    let afterQuery: SqlHook = async () => undefined;
    const trace: string[] = [];
    // Test-only injection: normal shipped getDb/config/active-session checks are untouched.
    // Source service calls use the actual restricted runtime role and real Drizzle SQL.
    const connect = async () => {
      const client = await activePool.connect();
      await client.query("SET ROLE circles_app_runtime");
      return new Proxy(client, {
        get(target, key) {
          if (key === "query")
            return async (...args: unknown[]) => {
              const input = args[0] as string | { text: string };
              const text = typeof input === "string" ? input : input.text;
              const values = Array.isArray(args[1]) ? args[1] : [];
              trace.push(text);
              const result = await (
                target.query as (...args: unknown[]) => Promise<unknown>
              ).apply(target, args);
              await afterQuery(text, values);
              return result;
            };
          if (key === "release")
            return () => {
              // This fixture always uses one restricted role; reset before returning admin client.
              void target.query("RESET ROLE").then(
                () => target.release(),
                () => target.release(true),
              );
            };
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    };
    // Preserve instanceof Pool: Drizzle must pin a single client for BEGIN/COMMIT.
    const wrapped = new Proxy(activePool, {
      get(target, key) {
        if (key === "connect") return connect;
        if (key === "query")
          return async (...args: unknown[]) => {
            const client = await connect();
            try {
              return await (
                client.query as (...args: unknown[]) => Promise<unknown>
              ).apply(client, args);
            } finally {
              client.release();
            }
          };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const db = drizzle(wrapped, { schema: { ...schema, ...activitySchema } });
    return {
      pool: activePool,
      db,
      version,
      trace,
      stop,
      setAfterQuery(hook: SqlHook) {
        afterQuery = hook;
      },
      async begin(): Promise<PoolClient> {
        const client = await activePool.connect();
        await client.query("BEGIN");
        return client;
      },
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
