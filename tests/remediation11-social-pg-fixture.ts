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
import * as schema from "../drizzle/schema";
import * as activitySchema from "../drizzle/activity-schema";

// Binaries come from the CI image's postgresql-16 package when present; a local run can
// point CIRCLES_POSTGRES_BIN_DIR at any PostgreSQL 16 installation. The env read goes
// through an optional chain because the IR-04 source-eval harness loads this module with
// a process stub that has no env.
const envBinDir = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process?.env?.CIRCLES_POSTGRES_BIN_DIR;
const BIN = [
  envBinDir,
  "/usr/lib/postgresql/16/bin",
  "/usr/lib/postgresql/15/bin",
].find(
  (dir): dir is string =>
    typeof dir === "string" && existsSync(join(dir, "initdb")),
);
export const hasPostgres16 = typeof BIN === "string";
// Callers below only run when the fixture is available; this keeps BIN string-typed.
const BIN_DIR = typeof BIN === "string" ? BIN : "/usr/lib/postgresql/16/bin";
export type SqlHook = (
  sql: string,
  values: readonly unknown[],
) => Promise<void>;

export async function startSocialPostgresFixture() {
  if (!hasPostgres16) throw new Error("PostgreSQL 16 binaries are required");
  const root = mkdtempSync(join(tmpdir(), "remediation11-social-pg-"));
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
          command[0] === join(BIN_DIR, "postgres") &&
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
          join(BIN_DIR, "pg_ctl"),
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
      join(BIN_DIR, "initdb"),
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
      join(BIN_DIR, "pg_ctl"),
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
      application_name: "remediation11-social-fixture",
      connectionTimeoutMillis: 3_000,
    });
    const version = (
      await pool.query("select current_setting('server_version') as version")
    ).rows[0].version as string;
    if (!version.startsWith("16."))
      throw new Error("Fixture is not PostgreSQL 16");
    await pool.query(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;",
    );
    for (const path of [
      "drizzle/postgres/0000_circles_app.sql",
      "operations/migrations/0004_circles_app_integrity.sql",
      "operations/migrations/0006_circles_profile_onboarding.sql",
      "operations/migrations/0008_circles_home.sql",
      "operations/migrations/0010_circles_activity_inbox.sql",
      "operations/migrations/0026_circles_inbox_snapshot.sql",
    ])
      await pool.query(readFileSync(path, "utf8"));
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
