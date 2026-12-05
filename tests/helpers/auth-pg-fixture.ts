import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { databaseSchema, type CirclesDatabase } from "../../server/db";
import { SAFETY_FIXTURE_MIGRATIONS } from "./safety-pg-fixture";
import { replayLocalFixtureMigration } from "./migration-chain";

/** Reduced auth prerequisite fixture: no operations health/0061/other workstream schema proof. */
export async function startAuthPostgres(major: 16 | 17) {
  const bin = `/usr/lib/postgresql/${major}/bin`;
  if (!existsSync(join(bin, "postgres")) || !existsSync(join(bin, "initdb")))
    throw new Error(`PostgreSQL ${major} required`);
  const version = execFileSync(join(bin, "postgres"), ["--version"], {
    encoding: "utf8",
  });
  if (!version.includes(` ${major}.`))
    throw new Error("Incorrect PostgreSQL major");
  const listener = createServer();
  await new Promise<void>((resolve) =>
    listener.listen(0, "127.0.0.1", resolve),
  );
  const address = listener.address();
  if (!address || typeof address === "string")
    throw new Error("Fixture port unavailable");
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  if (port === 3000 || port === 8081)
    throw new Error("Fixture cannot use application ports");
  const root = mkdtempSync(join(tmpdir(), `circles-auth-pg${major}-`));
  const data = join(root, "data");
  mkdirSync(join(root, "socket"), { mode: 0o700 });
  let started = false;
  let owner: Pool | undefined;
  let runtime: Pool | undefined;
  const stop = async () => {
    let failure: unknown;
    try {
      await runtime?.end();
      await owner?.end();
    } catch (error) {
      failure = error;
    }
    try {
      if (started)
        execFileSync(
          join(bin, "pg_ctl"),
          ["-D", data, "-m", "immediate", "-w", "stop"],
          { timeout: 15000, stdio: "pipe" },
        );
    } catch (error) {
      failure ??= error;
    }
    started = false;
    rmSync(root, { recursive: true, force: true });
    if (failure) throw failure;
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
      { timeout: 60000, stdio: "pipe" },
    );
    execFileSync(
      join(bin, "pg_ctl"),
      [
        "-D",
        data,
        "-l",
        join(root, "postgres.log"),
        "-o",
        `-h 127.0.0.1 -p ${port} -c unix_socket_directories='' -c statement_timeout=15000 -c lock_timeout=5000 -c TimeZone=UTC`,
        "-w",
        "start",
      ],
      { timeout: 60000, stdio: "pipe" },
    );
    started = true;
    const config = {
      host: "127.0.0.1",
      port,
      user: "postgres",
      database: "postgres",
      max: 8,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 1000,
    };
    owner = new Pool({
      ...config,
      application_name: "circles-auth-fixture-owner",
    });
    await owner.query(
      "CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE ROLE circles_admin_runtime;CREATE ROLE circles_admin_native_executor",
    );
    const migrationOwner = await owner.connect();
    try {
      for (const path of SAFETY_FIXTURE_MIGRATIONS)
        await replayLocalFixtureMigration(migrationOwner, path);
    } finally {
      migrationOwner.release();
    }
    runtime = new Pool({
      ...config,
      options: "-c role=circles_app_runtime",
      application_name: "circles-auth-fixture-runtime",
    });
    const db = drizzle(runtime, {
      schema: databaseSchema,
    }) as unknown as CirclesDatabase;
    return { owner, runtime, db, stop, major, version: version.trim() };
  } catch (error) {
    await stop();
    throw error;
  }
}
