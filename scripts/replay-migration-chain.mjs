#!/usr/bin/env node
/**
 * Rebuilds the whole Circles schema from zero on a disposable PostgreSQL 17 cluster, in the order
 * operations/migrations/chain-manifest.json declares, then replays the chain twice more to prove
 * no migration changes an already-migrated database. A disaster-recovery rebuild or a new
 * environment takes exactly this path, so a chain that cannot replay here cannot be rebuilt.
 *
 * Deterministic and offline: the cluster lives in a private temp directory on loopback, the
 * provider objects a hosted Supabase project supplies (API roles, pg_cron, the private admin
 * rollout) come from operations/tests/fixtures/chain-replay-provider-baseline.sql, and no DSN,
 * credential or remote host is accepted.
 *
 *   POSTGRES17_BIN=/usr/lib/postgresql/17/bin node scripts/replay-migration-chain.mjs
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadChainManifest } from "./lib/migration-chain-manifest.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BIN = [process.env.POSTGRES17_BIN, "/usr/lib/postgresql/17/bin"].find(
  (dir) => dir && existsSync(join(dir, "initdb")),
);
const BASELINE_FIXTURE =
  "operations/tests/fixtures/chain-replay-provider-baseline.sql";
const APPROVAL =
  "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'";
/**
 * 0032 activates the dedicated login with a privately supplied SCRAM verifier. This one is
 * well-formed but synthetic (no password hashes to it), so the disposable login is unusable.
 */
const SYNTHETIC_SCRAM_VERIFIER = `SCRAM-SHA-256$32768:${"A".repeat(22)}==$${"B".repeat(43)}=:${"C".repeat(43)}=`;
/** Every schema the chain owns. Provider stand-ins (cron, circles_admin) are excluded. */
const APP_SCHEMAS = [
  "circles_app",
  "circles_auth",
  "circles_identity",
  "circles_media",
  "circles_ops",
  "circles_publish",
  "circles_retention",
  "circles_stories",
];

const safeEnv = () => ({
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  LANG: "C",
  LC_ALL: "C",
  PGCONNECT_TIMEOUT: "5",
});

function pass(name) {
  console.log(`PASS: ${name}`);
}

async function freePort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((done) => listener.close(done));
  return port;
}

function tool(name, args) {
  return execFileSync(join(BIN, name), args, {
    env: safeEnv(),
    timeout: 120_000,
    stdio: "pipe",
    encoding: "utf8",
  });
}

function psql(port, path) {
  return spawnSync(
    join(BIN, "psql"),
    [
      "-X",
      "-q",
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      APPROVAL,
      "-f",
      join(ROOT, path),
    ],
    {
      env: {
        ...safeEnv(),
        PGOPTIONS: `-c circles.app_login_scram_verifier=${SYNTHETIC_SCRAM_VERIFIER}`,
      },
      encoding: "utf8",
      timeout: 600_000,
    },
  );
}

const ident = (name) => `"${String(name).replaceAll('"', '""')}"`;

/**
 * The original private-schema rollout installed browser-denial policies and a survivor plus a
 * duplicate copy of each policy that 0021 consolidates. A fresh chain never had them, so the
 * replay recreates the exact reviewed definitions (read from 0021 itself) just before it runs.
 */
async function seedLegacyAdminPolicies(db) {
  for (const table of [
    "circles",
    "comments",
    "liveViewers",
    "memberships",
    "posts",
    "profiles",
    "reactions",
    "reports",
    "streams",
    "users",
  ]) {
    await db.query(
      `CREATE POLICY circles_app_deny_anon_authenticated ON circles_app.${ident(table)} AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)`,
    );
  }
  const source = readFileSync(
    join(
      ROOT,
      "operations/migrations/0021_circles_duplicate_policy_consolidation.sql",
    ),
    "utf8",
  );
  const fixedRows = async (cte) => {
    const match = source.match(
      new RegExp(
        `WITH ${cte}\\(([^)]+)\\) AS \\((\\s*VALUES[\\s\\S]*?)\\), (?:role_oids|observed)`,
      ),
    );
    assert(match, `0021 no longer declares ${cte}`);
    const result = await db.query({
      text: `SELECT * FROM (${match[2]}) AS fixed(${match[1]})`,
      rowMode: "array",
    });
    return result.rows;
  };
  const commands = { r: "SELECT", a: "INSERT", w: "UPDATE", "*": "ALL" };
  const policy = (name, schema, table, mode, cmd, role, qual, check) => {
    let statement = `CREATE POLICY ${ident(name)} ON ${ident(schema)}.${ident(table)} AS ${mode} FOR ${commands[cmd]} TO ${role}`;
    if (qual !== null) statement += ` USING (${qual})`;
    if (check !== null) statement += ` WITH CHECK (${check})`;
    return statement;
  };
  for (const [schema, table, survivor, duplicate, cmd, qual, check] of await fixedRows(
    "expected_pairs",
  )) {
    for (const name of [survivor, duplicate]) {
      await db.query(
        policy(name, schema, table, "PERMISSIVE", cmd, "circles_admin_runtime", qual, check),
      );
    }
  }
  for (const [schema, table, name, permissive, cmd, qual, check] of await fixedRows(
    "expected_native_policies",
  )) {
    await db.query(
      policy(
        name,
        schema,
        table,
        permissive ? "PERMISSIVE" : "RESTRICTIVE",
        cmd,
        "circles_admin_native_executor",
        qual,
        check,
      ),
    );
  }
}

/** Hooks that stand in for provider-side state at the point in history it existed. */
const BEFORE_MIGRATION = {
  "operations/migrations/0021_circles_duplicate_policy_consolidation.sql":
    seedLegacyAdminPolicies,
};

function schemaDump(port) {
  return (
    tool("pg_dump", [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "postgres",
      "-d",
      "postgres",
      "--schema-only",
      "--no-comments",
      ...APP_SCHEMAS.flatMap((schema) => ["-n", schema]),
    ])
      .replace(/^-- Dumped (from|by) .*$/gm, "")
      // pg_dump 17.6+ fences the script with a random per-run key.
      .replace(/^\\(un)?restrict .*$/gm, "")
  );
}

/** Lines present in only one of two dumps: enough to name the object that drifted. */
function dumpDrift(before, after) {
  const count = (text) => {
    const lines = new Map();
    for (const line of text.split("\n"))
      lines.set(line, (lines.get(line) ?? 0) + 1);
    return lines;
  };
  const a = count(before);
  const b = count(after);
  const drift = [];
  for (const [line, n] of a)
    if ((b.get(line) ?? 0) < n) drift.push(`- ${line}`);
  for (const [line, n] of b)
    if ((a.get(line) ?? 0) < n) drift.push(`+ ${line}`);
  return drift.slice(0, 40).join("\n");
}

async function expectDenied(db, statement, label) {
  await db.query("SAVEPOINT denied");
  try {
    await db.query(statement);
  } catch (error) {
    await db.query("ROLLBACK TO SAVEPOINT denied");
    assert.equal(error.code, "42501", `${label}: ${error.message}`);
    return;
  }
  throw new Error(`${label} was allowed`);
}

async function behaviourChecks(db) {
  // Deleting a moderator's account keeps the bans and audit rows they wrote.
  await db.query("BEGIN");
  await db.query(
    `INSERT INTO circles_app.users (id, "openId") VALUES (9001, 'replay-owner'), (9002, 'replay-moderator'), (9003, 'replay-banned')`,
  );
  await db.query(
    `INSERT INTO circles_app.circles (id, "ownerId", name, description, category) VALUES (9101, 9001, 'Replay', 'Synthetic', 'Art')`,
  );
  await db.query(
    `INSERT INTO circles_app."circleBans" ("circleId", "userId", "bannedBy") VALUES (9101, 9003, 9002)`,
  );
  await db.query(
    `INSERT INTO circles_app."circleMemberAudit" ("circleId", "actorId", "subjectId", action) VALUES (9101, 9002, 9003, 'member_removed')`,
  );
  await db.query(`DELETE FROM circles_app.users WHERE id = 9002`);
  const bans = await db.query(
    `SELECT "userId", "bannedBy" FROM circles_app."circleBans" WHERE "circleId" = 9101`,
  );
  assert.deepEqual(bans.rows, [{ userId: 9003, bannedBy: null }]);
  const audit = await db.query(
    `SELECT "actorId", "subjectId" FROM circles_app."circleMemberAudit" WHERE "circleId" = 9101`,
  );
  assert.deepEqual(audit.rows, [{ actorId: null, subjectId: 9003 }]);
  await db.query(`DELETE FROM circles_app.users WHERE id = 9003`);
  const afterSubject = await db.query(
    `SELECT (SELECT count(*)::int FROM circles_app."circleBans" WHERE "circleId" = 9101) AS bans,
            (SELECT count(*)::int FROM circles_app."circleMemberAudit" WHERE "circleId" = 9101 AND "subjectId" IS NULL) AS audit`,
  );
  // The ban goes with the banned account (nobody left to keep out); the audit trail stays.
  assert.deepEqual(afterSubject.rows, [{ bans: 0, audit: 1 }]);
  await db.query("ROLLBACK");
  pass("deleting a moderator keeps their bans (bannedBy NULL) and audit rows");

  // The runtime role can open and close safety records but never erase them.
  await db.query("BEGIN");
  await db.query("SET LOCAL ROLE circles_app_runtime");
  for (const table of [
    "accountSuspensions",
    "moderationCases",
    "contentTakedowns",
    "safetyReports",
  ]) {
    await expectDenied(
      db,
      `DELETE FROM circles_app.${ident(table)} WHERE false`,
      `runtime DELETE on ${table}`,
    );
  }
  await expectDenied(
    db,
    `UPDATE circles_app."safetyReports" SET "reporterId" = "reporterId" WHERE false`,
    "runtime UPDATE of safetyReports.reporterId",
  );
  await db.query(
    `UPDATE circles_app."safetyReports" SET reason = reason, status = status, "reviewedBy" = "reviewedBy", "reviewedAt" = "reviewedAt", "resolutionNote" = "resolutionNote", "updatedAt" = "updatedAt" WHERE false`,
  );
  await db.query(
    `UPDATE circles_app."accountSuspensions" SET "liftedAt" = now(), "liftedBy" = NULL WHERE false`,
  );
  await db.query(
    `UPDATE circles_app."contentTakedowns" SET "liftedAt" = now(), "liftedBy" = NULL WHERE false`,
  );
  await db.query("ROLLBACK");
  pass(
    "runtime role is denied DELETE on suspensions, cases, takedowns and reports, and UPDATE beyond the columns the API writes",
  );

  const forced = await db.query(
    `SELECT relrowsecurity AND relforcerowsecurity AS forced FROM pg_class WHERE oid = 'circles_ops.health_runs'::regclass`,
  );
  assert.deepEqual(forced.rows, [{ forced: true }]);
  pass("circles_ops.health_runs has row-level security forced");

  const unindexed = await db.query(
    `SELECT pg_catalog.format('%s.%s(%s)', n.nspname, c.relname, a.attname) AS fk
       FROM pg_constraint AS con
       JOIN pg_class AS c ON c.oid = con.conrelid
       JOIN pg_namespace AS n ON n.oid = c.relnamespace
       JOIN pg_attribute AS a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
      WHERE con.contype = 'f' AND n.nspname = ANY($1::text[])
        AND NOT EXISTS (
          SELECT 1 FROM pg_index AS i
           WHERE i.indrelid = con.conrelid AND i.indisvalid
             AND (i.indkey::int2[])[0:cardinality(con.conkey) - 1] = con.conkey
        )
      ORDER BY 1`,
    [APP_SCHEMAS],
  );
  assert.deepEqual(
    unindexed.rows.map((row) => row.fk),
    [],
    "every foreign key in an application schema has a leading-column index",
  );
  pass("every application foreign key has a covering index");

  const invalid = await db.query(
    `SELECT i.indexrelid::regclass::text AS name FROM pg_index AS i JOIN pg_class AS c ON c.oid = i.indrelid JOIN pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = ANY($1::text[]) AND NOT (i.indisvalid AND i.indisready)`,
    [APP_SCHEMAS],
  );
  assert.deepEqual(invalid.rows, []);
  pass("no invalid or half-built index is left behind");

  const plan = await db.query(
    `EXPLAIN (FORMAT JSON) SELECT id FROM circles_app.profiles WHERE name ILIKE '%replay%'`,
  );
  await db.query("SET enable_seqscan = off");
  const forcedPlan = await db.query(
    `EXPLAIN (FORMAT JSON) SELECT id FROM circles_app.posts WHERE text ILIKE '%replay%'`,
  );
  await db.query("RESET enable_seqscan");
  assert(plan.rows.length > 0);
  assert.match(
    JSON.stringify(forcedPlan.rows),
    /posts_text_trgm_idx/,
    "posts.text ILIKE can use the trigram index",
  );
  pass("ILIKE search on posts.text can use the trigram index");
}

async function main() {
  if (!BIN) {
    throw new Error(
      "PostgreSQL 17 binaries not found; set POSTGRES17_BIN to the directory holding initdb",
    );
  }
  assert.match(tool("postgres", ["--version"]), /\(PostgreSQL\) 17\./);
  const manifest = loadChainManifest(ROOT);
  const directory = mkdtempSync(join(tmpdir(), "circles-chain-replay-"));
  const data = join(directory, "data");
  const port = await freePort();
  let started = false;
  let db;
  try {
    tool("initdb", [
      "-D",
      data,
      "-U",
      "postgres",
      "-A",
      "trust",
      "--no-locale",
      "--encoding=UTF8",
    ]);
    tool("pg_ctl", [
      "-D",
      data,
      "-l",
      join(directory, "postgres.log"),
      "-o",
      `-h 127.0.0.1 -p ${port} -k ${directory} -c cron.timezone=UTC`,
      "-w",
      "start",
    ]);
    started = true;
    db = new pg.Client({
      host: "127.0.0.1",
      port,
      user: "postgres",
      database: "postgres",
      application_name: "circles-chain-replay",
    });
    await db.connect();
    const bootstrap = psql(port, BASELINE_FIXTURE);
    assert.equal(bootstrap.status, 0, bootstrap.stderr);

    // The Drizzle baseline creates the schema from nothing and runs once; every migration after
    // it is replayed twice more.
    const chain = [{ path: manifest.baseline }, ...manifest.migrations];
    let firstFingerprint;
    let firstDump;
    for (const round of [1, 2, 3]) {
      for (const migration of round === 1 ? chain : manifest.migrations) {
        if (round === 1) await BEFORE_MIGRATION[migration.path]?.(db);
        const result = psql(port, migration.path);
        if (round > 1 && migration.rerun === "refuses") {
          assert.notEqual(
            result.status,
            0,
            `${migration.path} is declared to refuse a re-run but succeeded`,
          );
          continue;
        }
        if (result.status !== 0) {
          throw new Error(
            `round ${round}: ${migration.path} failed\n${result.stderr.slice(-2000)}`,
          );
        }
      }
      const dump = schemaDump(port);
      const fingerprint = createHash("sha256").update(dump).digest("hex");
      if (round === 1) {
        firstFingerprint = fingerprint;
        firstDump = dump;
        pass(
          `full chain (${chain.length} files) builds an empty PostgreSQL 17 from zero`,
        );
      } else {
        assert.equal(
          fingerprint,
          firstFingerprint,
          `round ${round} changed the schema; a migration is not idempotent\n${dumpDrift(firstDump, dump)}`,
        );
        pass(`replay round ${round} succeeds and leaves the schema unchanged`);
      }
    }
    await behaviourChecks(db);
  } finally {
    await db?.end().catch(() => undefined);
    if (started) {
      try {
        tool("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
      } catch {
        // Best effort: the directory is removed either way.
      }
    }
    rmSync(directory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
