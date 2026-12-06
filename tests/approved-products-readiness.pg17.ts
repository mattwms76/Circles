import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { databaseSchema } from "../server/db";
import { createRuntimeRolePool } from "../server/runtime-role-pool";
import { getSourceOperationalStatus } from "../server/_core/database-contracts";
import { checkBackendReadiness } from "../server/_core/readiness";

async function main() {
  const root = process.argv[2];
  if (
    !root ||
    !/^\/tmp\/circles-schema-b22-(?:with-old-hold|without-old-hold)\.[A-Za-z0-9_-]+$/.test(
      root,
    ) ||
    realpathSync(root) !== root
  )
    throw new Error("Owned readiness socket root refused");
  const marker = readFileSync(join(root, ".schema-owned"), "utf8");
  if (!/^\d+\n$/.test(marker))
    throw new Error("Owned readiness marker refused");
  const lines = readFileSync(join(root, "data/postmaster.pid"), "utf8").split(
    "\n",
  );
  if (
    lines[1] !== join(root, "data") ||
    lines[3] !== "55561" ||
    lines[4] !== root ||
    realpathSync(`/proc/${lines[0]}/exe`) !== "/home/ubuntu/pg17/bin/postgres"
  )
    throw new Error("Owned readiness postmaster identity refused");
  const pool = createRuntimeRolePool({
    host: root,
    port: 55561,
    user: "postgres",
    database: "postgres",
    max: 1,
    connectionTimeoutMillis: 3000,
    statement_timeout: 15000,
    application_name: "circles-approved-readiness-disposable-only",
  });
  const db = drizzle(pool, { schema: databaseSchema });
  try {
    const identity = await pool.query<{ role: string; version: string }>(
      "SELECT current_user::text AS role, current_setting('server_version') AS version LIMIT 1",
    );
    assert.equal(identity.rows[0]?.role, "circles_app_runtime");
    assert.equal(identity.rows[0]?.version, "17.11");
    assert.deepEqual(await getSourceOperationalStatus(db), {
      required: true,
      ready: true,
    });
    const status = await checkBackendReadiness({
      getDatabase: async () => db,
      databaseDeadlineMs: 5000,
      emailAuthEnabled: false,
      describeRateLimitStore: () => ({
        configured: "database",
        fellBackToMemory: false,
      }),
    });
    assert.equal(status.database, true);
    assert.equal(status.oauthState, true);
    assert.equal(status.rateLimitStore, true);
    assert.equal(status.ok, true);
    console.log(
      "PASS actual RuntimeRolePool identity + fresh full product selector/catalog + backend database/OAuth/rate-limit composite (7 assertions in4 groups; no provider/native proof)",
    );
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.name + ": " + error.message
      : "Owned readiness service failed",
  );
  process.exitCode = 1;
});
