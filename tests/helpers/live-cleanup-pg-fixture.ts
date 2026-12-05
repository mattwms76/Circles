import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { CirclesDatabase } from "../../server/db";
import { SAFETY_FIXTURE_MIGRATIONS } from "./safety-pg-fixture";
import { replayLocalFixtureMigration } from "./migration-chain";

/** Accepted 0061–0065 on reduced historical operations; never full cron/health rollout proof. */
const MIGRATIONS = SAFETY_FIXTURE_MIGRATIONS;

export async function startLiveCleanupPostgres(major: 16 | 17) {
  for (const key of Object.keys(process.env)) {
    if (
      /^(?:PG(?:HOST|PORT|USER|PASSWORD|DATABASE|SERVICE)|.*(?:DATABASE_URL|SECRET|TOKEN|PASSWORD|API_KEY))$/i.test(
        key,
      ) &&
      process.env[key]
    )
      throw new Error(
        "Credential-bearing environment is forbidden for this fixture.",
      );
  }
  const bin = `/usr/lib/postgresql/${major}/bin`;
  if (
    !execFileSync(join(bin, "postgres"), ["--version"], {
      encoding: "utf8",
      timeout: 5_000,
    }).startsWith(`postgres (PostgreSQL) ${major}.`)
  )
    throw new Error("Wrong PostgreSQL major.");
  const root = mkdtempSync(join(tmpdir(), `circles-live-pg${major}-`));
  const data = join(root, "data");
  let started = false;
  let pool: Pool | undefined;
  const command = (name: string, args: string[]) =>
    execFileSync(join(bin, name), args, { timeout: 30_000, stdio: "pipe" });
  const stop = async () => {
    try {
      await pool?.end();
    } finally {
      try {
        if (started || existsSync(join(data, "postmaster.pid")))
          command("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
      } finally {
        started = false;
        rmSync(root, { recursive: true, force: true });
      }
    }
  };
  try {
    command("initdb", [
      "-D",
      data,
      "-A",
      "trust",
      "-U",
      "postgres",
      "--no-locale",
      "--encoding=UTF8",
    ]);
    const listener = createServer();
    await new Promise<void>((resolve, reject) => {
      listener.once("error", reject);
      listener.listen(0, "127.0.0.1", resolve);
    });
    const address = listener.address();
    if (!address || typeof address === "string")
      throw new Error("Missing fixture port.");
    const port = address.port;
    await new Promise<void>((resolve, reject) =>
      listener.close((error) => (error ? reject(error) : resolve())),
    );
    if (port === 3000 || port === 8081)
      throw new Error("Forbidden service port.");
    command("pg_ctl", [
      "-D",
      data,
      "-l",
      join(root, "pg.log"),
      "-o",
      `-h 127.0.0.1 -p ${port} -c unix_socket_directories='' -c TimeZone=UTC -c statement_timeout=5000 -c lock_timeout=2000 -c max_connections=20`,
      "-w",
      "start",
    ]);
    started = true;
    pool = new Pool({
      host: "127.0.0.1",
      port,
      user: "postgres",
      database: "postgres",
      max: 8,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 5_000,
    });
    const identity = await pool.query(
      "select current_user as actor, host(inet_server_addr()) as address, current_setting('data_directory') as directory LIMIT 1",
    );
    if (
      identity.rows[0]?.actor !== "postgres" ||
      identity.rows[0]?.address !== "127.0.0.1" ||
      identity.rows[0]?.directory !== data
    )
      throw new Error("Fixture ownership mismatch.");
    await pool.query(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE circles_admin_runtime; CREATE ROLE circles_admin_native_executor;",
    );
    const migrationOwner = await pool.connect();
    try {
      for (const path of MIGRATIONS)
        await replayLocalFixtureMigration(migrationOwner, path);
    } finally {
      migrationOwner.release();
    }
    const owner = pool;
    const connect = async () => {
      const client = await owner.connect();
      await client.query("SET ROLE circles_app_runtime");
      const originalRelease = client.release.bind(client);
      client.release = (destroy?: boolean) => {
        void client.query("RESET ROLE").then(
          () => originalRelease(destroy),
          () => originalRelease(true),
        );
      };
      return client;
    };
    const runtime = new Proxy(owner, {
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
    const db = drizzle(runtime) as unknown as CirclesDatabase;
    return { db, owner, stop, migrations: MIGRATIONS };
  } catch (error) {
    await stop();
    throw error;
  }
}
