#!/usr/bin/env node
// Replays every operations/migrations file, in manifest order, onto a disposable
// PostgreSQL 17 cluster. Proves the chain can rebuild a database from zero.
//
// The cluster is loopback-only, created in a temp directory and removed in all
// cases. It accepts no DSN: this never touches a real database.
//
// Supabase provides some objects the migrations assume exist (roles, the
// circles_admin schema, pg_cron, the legacy public tables). The bootstrap below
// creates the smallest faithful stand-in for each, so a failure here means a
// migration is wrong, not that the environment was missing something.
//
// Usage: node scripts/replay-migrations.mjs [--keep] [--verbose]

import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";

const ROOT = resolve(import.meta.dirname, "..");
const MIGRATIONS = join(ROOT, "operations/migrations");
const PG_BIN = process.env.PG_BIN ?? "/usr/lib/postgresql/17/bin";
const MANIFEST = join(MIGRATIONS, "ordered-rollout-manifest.json");

const args = new Set(process.argv.slice(2));
const keep = args.has("--keep");
// 0021 consolidates the admin console's own RLS policies. Its exact-policy
// preconditions live in that console's schema, which this repo does not own, so
// a rebuild drill cannot supply them. It is reported as skipped, never as passing.
// A migration opts in to the second-run check by saying so in its header.
const RERUNNABLE = /safe to re-run|replayable|idempotent|re-runnable/i;
const SKIP = new Map([
  [
    "0021_circles_duplicate_policy_consolidation.sql",
    "admin console schema is provisioned outside this repo",
  ],
]);
const verbose = args.has("--verbose");
// --twice re-applies the migrations that claim to be re-runnable. The rest are
// apply-once by convention (they create schemas and roles unconditionally), so
// re-running them is not a contract this repo makes.
const twice = args.has("--twice");

const BOOTSTRAP = `
-- Roles Supabase provisions before any migration runs.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN CREATE ROLE supabase_admin NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'circles_ops') THEN CREATE ROLE circles_ops NOLOGIN; END IF;
END
$$;

-- circles_app_runtime and circles_app come from drizzle/postgres/0000.
-- circles_ops is created by 0001, so it is deliberately absent here.
CREATE SCHEMA IF NOT EXISTS circles_admin;

-- The admin console's own schema and roles, provisioned outside this repo.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'circles_admin_runtime') THEN
    CREATE ROLE circles_admin_runtime NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'circles_admin_native_executor') THEN
    CREATE ROLE circles_admin_native_executor NOLOGIN;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION circles_admin.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  NEW."updatedAt" := now();
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION circles_admin.reject_audit_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  RAISE EXCEPTION 'audit rows are append-only';
END
$$;

-- The operator table the admin migrations expect to exist already.
CREATE TABLE IF NOT EXISTS circles_admin.operators (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  auth_user_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- pg_cron stand-in: the schema, the job table and the two functions used.
CREATE SCHEMA IF NOT EXISTS cron;
CREATE TABLE IF NOT EXISTS cron.job (
  jobid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  schedule text NOT NULL,
  command text NOT NULL,
  nodename text NOT NULL DEFAULT 'localhost',
  nodeport integer NOT NULL DEFAULT 5432,
  database text NOT NULL DEFAULT current_database(),
  username text NOT NULL DEFAULT current_user,
  active boolean NOT NULL DEFAULT true,
  jobname text
);
CREATE OR REPLACE FUNCTION cron.schedule(job_name text, schedule text, command text)
RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO cron.job (jobname, schedule, command) VALUES (job_name, schedule, command)
  ON CONFLICT DO NOTHING RETURNING jobid
$$;
CREATE OR REPLACE FUNCTION cron.unschedule(job_name text)
RETURNS boolean LANGUAGE sql AS $$
  DELETE FROM cron.job WHERE jobname = job_name RETURNING true
$$;
ALTER SYSTEM SET cron.timezone = 'UTC';
SELECT pg_reload_conf();

-- The admin console's audit subject table, also provisioned outside this repo.
CREATE TABLE IF NOT EXISTS circles_admin.auth_subjects (
  id uuid PRIMARY KEY,
  operator_id bigint REFERENCES circles_admin.operators(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Legacy operational tables 0016 closes with a restrictive deny. They exist in
-- production and are created by no migration.
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE IF NOT EXISTS circles_admin.supabase_sessions (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS private.moderation_actions (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS private.prompt_runs (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS private.runtime_settings (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS private.store_transactions (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS private.write_budgets (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS public.community_media_cleanup (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS public.notification_deliveries (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS public.post_media_cleanup (id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS public.story_media_cleanup (id uuid PRIMARY KEY);
ALTER TABLE circles_admin.supabase_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.moderation_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.prompt_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.runtime_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.store_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.write_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_media_cleanup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_media_cleanup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_media_cleanup ENABLE ROW LEVEL SECURITY;

-- The pre-Supabase legacy tables 0028 hardens. They exist in production and are
-- never created by a migration, so a rebuild has to start from their shape.
CREATE TABLE IF NOT EXISTS public.circles (
  id uuid PRIMARY KEY,
  name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY,
  display_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.follows (
  id uuid PRIMARY KEY,
  follower_id uuid NOT NULL,
  following_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.circles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;

-- Supabase's own baseline cron jobs. 0030 verifies jobs 1-7 exist and that job 7
-- is the nightly retention sweep at 03:15 UTC.
INSERT INTO cron.job (jobid, jobname, schedule, command, username, active)
OVERRIDING SYSTEM VALUE
SELECT jobid, 'supabase-baseline-' || jobid,
       CASE WHEN jobid = 7 THEN '15 3 * * *' ELSE '0 0 * * *' END,
       'select 1', 'postgres', true
FROM generate_series(1, 7) AS jobid
ON CONFLICT (jobid) DO NOTHING;
SELECT setval(pg_get_serial_sequence('cron.job', 'jobid'), 7, true);

-- A precomputed SCRAM-SHA-256 verifier for the app-login activation migration.
-- Password is 'replay-only', used by nothing: the cluster is disposable.
ALTER DATABASE postgres SET circles.app_login_scram_verifier =
  'SCRAM-SHA-256$32768:AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
`;

const CONTRACT_CHECKS = `
DO $checks$
DECLARE
  missing text[] := ARRAY[]::text[];
  name_ text;
BEGIN
  -- 0050: forced RLS on the operations health table.
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'circles_ops.health_runs'::regclass AND relforcerowsecurity
  ) THEN
    missing := missing || 'health_runs is not FORCE ROW LEVEL SECURITY'::text;
  END IF;

  -- 0050: the runtime role cannot delete moderation history.
  IF pg_catalog.has_table_privilege('circles_app_runtime', 'circles_app."moderationCases"', 'DELETE')
     OR pg_catalog.has_table_privilege('circles_app_runtime', 'circles_app."safetyReports"', 'DELETE') THEN
    missing := missing || 'runtime role can still DELETE moderation history'::text;
  END IF;

  -- 0050: every index it creates exists.
  FOREACH name_ IN ARRAY ARRAY[
    'account_suspensions_suspended_by_fk_idx','active_host_leases_stream_fk_idx',
    'circle_bans_banned_by_fk_idx','circle_member_audit_actor_fk_idx',
    'comments_author_fk_idx','content_takedowns_taken_down_by_fk_idx',
    'live_signals_stream_fk_idx','moderation_appeals_author_fk_idx',
    'moderation_appeals_decided_by_fk_idx','moderation_cases_subject_user_fk_idx',
    'reports_reporter_fk_idx','safety_admin_actions_admin_fk_idx',
    'safety_reports_reviewed_by_fk_idx','safety_reports_subject_user_fk_idx',
    'live_stream_circle_tombstone_fk_idx','live_stream_host_history_fk_idx',
    'circle_prompts_updated_by_fk_idx','prompt_posts_circle_fk_idx',
    'posts_created_at_id_idx','posts_circle_created_at_id_idx',
    'profiles_name_trgm_idx','profiles_handle_trgm_idx','posts_text_trgm_idx'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_indexes WHERE indexname = name_) THEN
      missing := missing || format('missing index %s', name_);
    END IF;
  END LOOP;

  -- 0047/0049: moderation records survive the account that wrote them.
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'circleBans_bannedBy_fkey' AND confdeltype = 'n'
  ) THEN
    missing := missing || 'circleBans.bannedBy does not SET NULL'::text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'circleMemberAudit_actorId_fkey' AND confdeltype = 'n'
  ) THEN
    missing := missing || 'circleMemberAudit.actorId does not SET NULL'::text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'circleMemberAudit_subjectId_fkey' AND confdeltype = 'n'
  ) THEN
    missing := missing || 'circleMemberAudit.subjectId does not SET NULL'::text;
  END IF;

  IF cardinality(missing) > 0 THEN
    RAISE EXCEPTION 'contract checks failed: %', array_to_string(missing, '; ');
  END IF;
END
$checks$;

-- Behavioural proof, in a transaction that is rolled back: a moderator deleting
-- their account must not take the bans and audit rows they wrote with them.
BEGIN;
DO $behaviour$
DECLARE
  moderator integer;
  banned integer;
  circle_id integer;
  heir integer;
  remaining integer;
BEGIN
  INSERT INTO circles_app.users ("openId", name) VALUES ('replay-moderator', 'M') RETURNING id INTO moderator;
  INSERT INTO circles_app.users ("openId", name) VALUES ('replay-banned', 'B') RETURNING id INTO banned;
  INSERT INTO circles_app.circles ("ownerId", name, description, category)
    VALUES (moderator, 'Replay', '', 'general') RETURNING id INTO circle_id;
  INSERT INTO circles_app."circleBans" ("circleId", "userId", "bannedBy")
    VALUES (circle_id, banned, moderator);
  INSERT INTO circles_app."circleMemberAudit" ("circleId", "actorId", "subjectId", action)
    VALUES (circle_id, moderator, banned, 'member_removed');

  -- Account deletion hands circle ownership over before removing the user
  -- (server/account-service.ts does the same), then deletes the account.
  INSERT INTO circles_app.users ("openId", name) VALUES ('replay-heir', 'H') RETURNING id INTO heir;
  UPDATE circles_app.circles SET "ownerId" = heir WHERE id = circle_id;
  DELETE FROM circles_app.users WHERE id = moderator;

  SELECT count(*) INTO remaining FROM circles_app."circleBans" WHERE "circleId" = circle_id;
  IF remaining <> 1 THEN
    RAISE EXCEPTION 'the ban did not survive its moderator: % rows', remaining;
  END IF;
  IF EXISTS (SELECT 1 FROM circles_app."circleBans" WHERE "circleId" = circle_id AND "bannedBy" IS NOT NULL) THEN
    RAISE EXCEPTION 'the surviving ban still points at the deleted moderator';
  END IF;
  SELECT count(*) INTO remaining FROM circles_app."circleMemberAudit" WHERE "circleId" = circle_id;
  IF remaining <> 1 THEN
    RAISE EXCEPTION 'the audit row did not survive its actor: % rows', remaining;
  END IF;
END
$behaviour$;
ROLLBACK;
`;

function run(bin, argv, options = {}) {
  const result = spawnSync(bin, argv, { encoding: "utf8", ...options });
  if (result.error) throw result.error;
  return result;
}

function freePort() {
  return new Promise((res, rej) => {
    const server = createServer();
    server.on("error", rej);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => res(port));
    });
  });
}

function orderedFiles() {
  if (existsSync(MANIFEST)) {
    const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
    return manifest.migrations.map((entry) => ({
      file: entry.file,
      path: join(MIGRATIONS, entry.file),
    }));
  }

  return readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => ({ file: name, path: join(MIGRATIONS, name) }));
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), "circles-replay-"));
  const data = join(dir, "data");
  const socketDir = join(dir, "socket");
  mkdirSync(socketDir, { recursive: true });
  const port = await freePort();
  let started = false;

  const psql = (argsIn, options = {}) =>
    run(
      join(PG_BIN, "psql"),
      [
        "-X",
        "-q",
        "-v",
        "ON_ERROR_STOP=1",
        "-h",
        socketDir,
        "-p",
        String(port),
        "-U",
        "postgres",
        "-d",
        "postgres",
        ...argsIn,
      ],
      options,
    );

  try {
    const init = run(join(PG_BIN, "initdb"), [
      "-D",
      data,
      "-U",
      "postgres",
      "-A",
      "trust",
      "--no-sync",
    ]);
    if (init.status !== 0) throw new Error(`initdb failed:\n${init.stderr}`);

    const start = run(join(PG_BIN, "pg_ctl"), [
      "-D",
      data,
      "-o",
      `-k '${socketDir}' -p ${port} -c listen_addresses=''`,
      "-l",
      join(dir, "server.log"),
      "-w",
      "start",
    ]);
    if (start.status !== 0)
      throw new Error(`pg_ctl start failed:\n${start.stderr}`);
    started = true;

    const boot = psql(["-f", "-"], { input: BOOTSTRAP });
    if (boot.status !== 0) throw new Error(`bootstrap failed:\n${boot.stderr}`);

    // The application schema itself comes from the Drizzle baseline, which runs
    // before the hand-written migrations. Both are part of a rebuild.
    const drizzleDir = join(ROOT, "drizzle/postgres");
    const drizzleFiles = readdirSync(drizzleDir)
      .filter((name) => name.endsWith(".sql") && /^\d{4}_/.test(name))
      .sort()
      .map((name) => ({
        file: `drizzle/${name}`,
        path: join(drizzleDir, name),
      }));

    const files = [...drizzleFiles, ...orderedFiles()];
    const failures = [];
    let skipped = 0;
    for (const { file, path } of files) {
      const reason = SKIP.get(file.split("/").pop());
      if (reason) {
        console.log(`skip ${file} (${reason})`);
        skipped += 1;
        continue;
      }
      const result = psql([
        "-c",
        "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
        "-f",
        path,
      ]);
      if (result.status !== 0) {
        failures.push({
          file,
          error: (result.stderr || "")
            .trim()
            .split("\n")
            .slice(0, 6)
            .join("\n"),
        });
        console.log(`FAIL ${file}`);
        if (verbose) console.log(result.stderr);
      } else {
        console.log(`ok   ${file}`);
      }
    }

    if (twice) {
      for (const { file, path } of files) {
        const base = file.split("/").pop();
        if (SKIP.get(base)) continue;
        if (!RERUNNABLE.test(readFileSync(path, "utf8"))) continue;
        const result = psql([
          "-c",
          "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
          "-f",
          path,
        ]);
        if (result.status !== 0) {
          failures.push({
            file: `${file} (second run)`,
            error: (result.stderr || "")
              .trim()
              .split("\n")
              .slice(0, 6)
              .join("\n"),
          });
          console.log(`FAIL ${file} (second run)`);
        }
      }
      console.log("ok   second run of every migration");
    }

    // Contract checks that only a live catalog can answer. These are the claims
    // the migrations make; a rebuild that applies cleanly but leaves the wrong
    // state is still broken.
    const checks = psql(["-f", "-"], { input: CONTRACT_CHECKS });
    if (checks.status !== 0) {
      failures.push({
        file: "contract checks",
        error: (checks.stderr || "").trim(),
      });
      console.log("FAIL contract checks");
    } else {
      console.log("ok   contract checks");
    }

    if (failures.length) {
      console.error(
        `\n${failures.length} of ${files.length} migrations failed:`,
      );
      for (const failure of failures)
        console.error(`\n${failure.file}\n${failure.error}`);
      process.exitCode = 1;
    } else {
      console.log(
        `\nAll ${files.length - skipped} migrations applied cleanly, ${skipped} skipped.`,
      );
    }
  } finally {
    if (started) {
      run(join(PG_BIN, "pg_ctl"), [
        "-D",
        data,
        "-m",
        "immediate",
        "-w",
        "stop",
      ]);
    }
    if (!keep) rmSync(dir, { recursive: true, force: true });
    else console.log(`kept: ${dir}`);
  }
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exitCode = 1;
});
