import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Database } from "../../server/social-core";
import { SAFETY_FIXTURE_MIGRATIONS } from "./safety-pg-fixture";
import { replayLocalFixtureMigration } from "./migration-chain";

// Test-only major selection. Strict global setup still requires genuine PG17 AND PG16 binaries;
// this fixture never aliases one major as the other and never accepts a connection string.
const major = process.env.CIRCLES_WRITES_PG_MAJOR === "16" ? "16" : "17";
const bin = `/usr/lib/postgresql/${major}/bin`;
export const hasWritesPostgres =
  existsSync(join(bin, "postgres")) && existsSync(join(bin, "initdb"));
async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No synthetic PG port");
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}
export async function startWritesPostgres() {
  const version = execFileSync(join(bin, "postgres"), ["--version"], {
    encoding: "utf8",
    timeout: 5_000,
  });
  if (!version.includes(`PostgreSQL) ${major}.`))
    throw new Error("Wrong PostgreSQL major for focused fixture");
  const root = mkdtempSync(join(tmpdir(), `circles-writes-pg${major}-`));
  const data = join(root, "data");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  let started = false;
  let pool: Pool | undefined;
  const emergencyStop = () => {
    if (started && existsSync(join(data, "postmaster.pid")))
      execFileSync(
        join(bin, "pg_ctl"),
        ["-D", data, "-m", "immediate", "-w", "stop"],
        { timeout: 15_000, stdio: "pipe" },
      );
    if (existsSync(join(data, "postmaster.pid")))
      throw new Error("Focused PG cleanup failed");
    started = false;
    rmSync(root, { recursive: true, force: true });
  };
  process.once("exit", emergencyStop);
  const stop = async () => {
    try {
      await pool?.end();
    } finally {
      emergencyStop();
      process.off("exit", emergencyStop);
    }
    if (existsSync(root))
      throw new Error("Focused PG directory cleanup failed");
  };
  try {
    const port = await freePort();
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
      application_name: "circles-writes-synthetic-fixture",
    });
    await pool.query(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE circles_admin_runtime; CREATE ROLE circles_admin_native_executor",
    );
    const migrationOwner = await pool.connect();
    try {
      for (const path of SAFETY_FIXTURE_MIGRATIONS)
        await replayLocalFixtureMigration(migrationOwner, path);
    } finally {
      migrationOwner.release();
    }
    const activePool = pool;
    const connect = async () => {
      const client = await activePool.connect();
      await client.query("SET ROLE circles_app_runtime");
      const release = client.release.bind(client);
      client.release = (destroy?: boolean) => {
        void client.query("RESET ROLE").then(
          () => release(destroy),
          () => release(true),
        );
      };
      return client;
    };
    const runtimePool = new Proxy(activePool, {
      get(target, key) {
        if (key === "connect") return connect;
        if (key === "query")
          return async (...args: unknown[]) => {
            const client = await connect();
            try {
              return await (
                client.query as (...values: unknown[]) => Promise<unknown>
              ).apply(client, args);
            } finally {
              client.release();
            }
          };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    // Direct table/SQL API uses the actual restricted role; no relational schema fallback/authority.
    const db = drizzle(runtimePool) as unknown as Database;
    return { pool: activePool, db, stop, major };
  } catch (error) {
    await stop();
    throw error;
  }
}
