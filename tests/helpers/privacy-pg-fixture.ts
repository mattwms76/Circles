import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { databaseSchema } from "../../drizzle/database-schema";
import type { CirclesDatabase } from "../../server/db";
import {
  createRuntimeRolePool,
  type RuntimeRolePool,
} from "../../server/runtime-role-pool";
import { SAFETY_FIXTURE_MIGRATIONS } from "./safety-pg-fixture";
import { replayLocalFixtureMigration } from "./migration-chain";

/** Domain migration drill, not pg_cron/full operational recovery or production schema proof. */
export async function startPrivacyPostgres() {
  const bin =
    process.env.CIRCLES_PRIVACY_PG_BIN ??
    process.env.CIRCLES_SAFETY_PG_BIN ??
    "/usr/lib/postgresql/17/bin";
  if (
    !["/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/17/bin"].includes(bin)
  )
    throw new Error(
      "Privacy fixture requires an explicitly supported local PostgreSQL binary",
    );
  const major = bin.includes("/17/") ? "17" : "16";
  const version = execFileSync(join(bin, "postgres"), ["--version"], {
    encoding: "utf8",
    timeout: 5_000,
  });
  if (!version.includes(`PostgreSQL) ${major}.`))
    throw new Error("PostgreSQL major mismatch");
  const root = mkdtempSync(join(tmpdir(), "circles-privacy-pg-"));
  const data = join(root, "data");
  mkdirSync(join(root, "socket"), { mode: 0o700 });
  const listener = createServer();
  await new Promise<void>((resolve) =>
    listener.listen(0, "127.0.0.1", resolve),
  );
  const address = listener.address();
  await new Promise<void>((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  if (!address || typeof address === "string")
    throw new Error("No fixture port");
  let pool: Pool | undefined;
  let runtimePool: RuntimeRolePool | undefined;
  const stop = async () => {
    await runtimePool?.end();
    runtimePool = undefined;
    await pool?.end();
    pool = undefined;
    if (existsSync(join(data, "postmaster.pid"))) {
      execFileSync(
        join(bin, "pg_ctl"),
        ["-D", data, "-m", "immediate", "-w", "stop"],
        { timeout: 15_000, stdio: "pipe" },
      );
      if (existsSync(join(data, "postmaster.pid")))
        throw new Error("Privacy PostgreSQL cleanup failed");
    }
    rmSync(root, { recursive: true, force: true });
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
    execFileSync(
      join(bin, "pg_ctl"),
      [
        "-D",
        data,
        "-l",
        join(root, "postgres.log"),
        "-o",
        `-h 127.0.0.1 -p ${address.port} -c unix_socket_directories='' -c TimeZone=UTC -c statement_timeout=15000 -c lock_timeout=5000`,
        "-w",
        "start",
      ],
      { timeout: 60_000, stdio: "pipe" },
    );
    pool = new Pool({
      host: "127.0.0.1",
      port: address.port,
      user: "postgres",
      database: "postgres",
      max: 5,
      application_name: "circles-privacy-synthetic-fixture",
      connectionTimeoutMillis: 10_000,
    });
    const owner = await pool.connect();
    try {
      await owner.query(
        "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE circles_admin_runtime; CREATE ROLE circles_admin_native_executor;",
      );
      await owner.query(
        "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
      );
      for (const path of SAFETY_FIXTURE_MIGRATIONS)
        await replayLocalFixtureMigration(owner, path);
    } finally {
      owner.release();
    }
    const activePool = pool;
    runtimePool = createRuntimeRolePool({
      host: "127.0.0.1",
      port: address.port,
      user: "postgres",
      database: "postgres",
      max: 5,
      connectionTimeoutMillis: 10_000,
      application_name: "circles-privacy-restricted-runtime",
    });
    const db: CirclesDatabase = drizzle(runtimePool, {
      schema: databaseSchema,
    });
    return { pool: activePool, db, stop, root, major };
  } catch (error) {
    await stop();
    throw error;
  }
}
