import { execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
  mkdirSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as coreSchema from "../../drizzle/schema";
import * as liveSchema from "../../drizzle/live-schema";
import * as sessionSchema from "../../drizzle/session-schema";
import * as activitySchema from "../../drizzle/activity-schema";
import * as moderationSchema from "../../drizzle/moderation-schema";
import * as mediaUploadBudgetSchema from "../../drizzle/media-upload-budget-schema";
import * as postPublishReceiptSchema from "../../drizzle/post-publish-receipt-schema";
import * as storiesSchema from "../../drizzle/stories-schema";
import * as memberFeaturesSchema from "../../drizzle/member-features-schema";

const BIN = "/home/ubuntu/pg17/bin";
const APP_ROOT = resolve(import.meta.dirname, "../..");
const SOURCE = join(
  APP_ROOT,
  "tests/fixtures/circles-source-b22afaf8-schema.sql",
);
const INSTALLER = join(
  dirname(APP_ROOT),
  "Circles-Admin/integration/prepared-approved-products-20261205/007_report_review_threshold.sql",
);
const SOURCE_HASH =
  "50c3a8c6c201a958b53d0592473b18b758e0e3875f689d9a66f80db5c9a27395";
const clean = {
  NODE_ENV: "test" as const,
  PATH: `${BIN}:/usr/bin:/bin`,
  LANG: "C.UTF-8",
  HOME: "/tmp",
  PGPASSFILE: "/dev/null",
  PGSERVICEFILE: "/dev/null",
  LD_LIBRARY_PATH: "/home/ubuntu/pg17/lib",
};

export async function startReportThresholdPostgres() {
  if (
    createHash("sha256").update(readFileSync(SOURCE)).digest("hex") !==
    SOURCE_HASH
  )
    throw new Error("Immutable G07 source fixture drift");
  const OUT = mkdtempSync(
    join(process.env.CIRCLES_G07_EVIDENCE_ROOT || tmpdir(), "g07-evidence-"),
  );
  mkdirSync(join(OUT, "logs"), { mode: 0o700 });
  writeFileSync(
    join(OUT, "inputs.json"),
    JSON.stringify(
      {
        source: SOURCE,
        installer: INSTALLER,
        sourceSha256: SOURCE_HASH,
        installerSha256: createHash("sha256")
          .update(readFileSync(INSTALLER))
          .digest("hex"),
      },
      null,
      2,
    ) + "\n",
  );
  const root = mkdtempSync("/tmp/g07-pg-");
  const data = join(root, "data");
  const marker = randomUUID();
  writeFileSync(join(root, "owner-marker"), marker, { mode: 0o600 });
  const pools: Pool[] = [];
  let started = false;
  let stopped = false;
  const ownedPids = () =>
    readdirSync("/proc").filter((pid) => {
      if (!/^\d+$/.test(pid)) return false;
      try {
        const args = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
        return (
          args[0] === join(BIN, "postgres") &&
          args.some((arg, i) => arg === "-D" && args[i + 1] === data)
        );
      } catch {
        return false;
      }
    });
  const cli = (name: string, args: string[], timeout = 30_000) =>
    execFileSync(join(BIN, name), args, {
      env: clean,
      timeout,
      maxBuffer: 12 * 1024 * 1024,
      encoding: "utf8",
    });
  function stopCluster() {
    if (stopped) return;
    if (readFileSync(join(root, "owner-marker"), "utf8") !== marker)
      throw new Error(`G07 marker mismatch; retained ${root}`);
    if (started) {
      const pidfile = join(data, "postmaster.pid");
      if (existsSync(pidfile)) {
        const lines = readFileSync(pidfile, "utf8").split("\n");
        if (lines[1] !== data || !ownedPids().includes(lines[0]!))
          throw new Error(`G07 PID identity mismatch; retained ${root}`);
        cli("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"], 15_000);
      } else if (ownedPids().length)
        throw new Error(`G07 missing PID; retained ${root}`);
      if (ownedPids().length || existsSync(pidfile))
        throw new Error(`G07 shutdown unconfirmed; retained ${root}`);
    }
    const pglog = join(root, "postgres.log");
    if (existsSync(pglog))
      writeFileSync(
        join(OUT, "logs", `pg17-${marker}.log`),
        readFileSync(pglog),
      );
    rmSync(root, { recursive: true, force: true });
    writeFileSync(
      join(OUT, "logs", `cleanup-${marker}.json`),
      JSON.stringify({
        root,
        marker,
        removed: !existsSync(root),
        postmasters: ownedPids().length,
      }) + "\n",
    );
    stopped = true;
    clearTimeout(deadline);
    process.off("exit", emergencyStop);
    process.off("SIGTERM", onTerminate);
    process.off("SIGINT", onTerminate);
  }
  function emergencyStop() {
    try {
      stopCluster();
    } catch (error) {
      writeFileSync(
        join(OUT, "logs", `cleanup-failed-${marker}.txt`),
        String(error) + "\n",
      );
      console.error(`G07 cleanup failed; retained ${root}`);
    }
  }
  function onTerminate() {
    emergencyStop();
    process.exit(143);
  }
  const deadline = setTimeout(onTerminate, 180_000);
  deadline.unref();
  process.once("exit", emergencyStop);
  process.once("SIGTERM", onTerminate);
  process.once("SIGINT", onTerminate);
  async function stop() {
    if (stopped) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all(pools.map((pool) => pool.end())),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("G07 pool teardown timed out")),
            5_000,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      stopCluster();
    }
  }
  try {
    if (!/^postgres \(PostgreSQL\) 17\./.test(cli("postgres", ["--version"])))
      throw new Error("PG17 required");
    cli(
      "initdb",
      [
        "-D",
        data,
        "-A",
        "trust",
        "-U",
        "fixture_superuser",
        "--no-locale",
        "--encoding=UTF8",
      ],
      60_000,
    );
    started = true;
    cli(
      "pg_ctl",
      [
        "-D",
        data,
        "-l",
        join(root, "postgres.log"),
        "-o",
        `-h '' -k ${root} -p 55407 -c TimeZone=UTC -c statement_timeout=15000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=15000`,
        "-w",
        "start",
      ],
      30_000,
    );
    const makePool = (role?: string) => {
      const pool = new Pool({
        host: root,
        port: 55407,
        user: "fixture_superuser",
        database: "postgres",
        max: 3,
        connectionTimeoutMillis: 3000,
        idleTimeoutMillis: 3000,
        query_timeout: 20000,
        options: role ? `-c role=${role}` : undefined,
      });
      pools.push(pool);
      return pool;
    };
    const owner = makePool();
    const identity = (
      await owner.query(
        "SELECT current_setting('server_version') AS version,current_setting('data_directory') AS directory,current_setting('listen_addresses') AS listen LIMIT 1",
      )
    ).rows[0];
    if (
      !/^17\./.test(identity.version) ||
      identity.directory !== data ||
      identity.listen !== ""
    )
      throw new Error("G07 cluster identity mismatch");
    await owner.query(
      "CREATE ROLE postgres LOGIN NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS; ALTER DATABASE postgres OWNER TO postgres;",
    );
    const psql = (path: string) =>
      cli(
        "psql",
        [
          "-X",
          "-v",
          "ON_ERROR_STOP=1",
          "-h",
          root,
          "-p",
          "55407",
          "-U",
          "postgres",
          "-d",
          "postgres",
          "-f",
          path,
        ],
        90_000,
      );
    writeFileSync(join(OUT, "logs", `source-${marker}.log`), psql(SOURCE));
    const app = makePool("circles_app_runtime");
    const admin = makePool("circles_admin_runtime");
    async function install() {
      writeFileSync(
        join(OUT, "logs", `install-${marker}.log`),
        psql(INSTALLER),
      );
      const catalog = (
        await owner.query(`SELECT pg_catalog.pg_get_functiondef(p.oid) AS definition,p.prosrc,p.proconfig,
        pg_catalog.pg_get_userbyid(p.proowner) AS owner,p.proacl::text AS acl,p.provolatile,p.prosecdef,
        p.proisstrict,p.proleakproof,p.proparallel,p.proretset,p.pronargdefaults,p.procost,p.prorows,
        pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,pg_catalog.pg_get_function_result(p.oid) AS result
        FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='circles_admin' AND p.proname='read_mobile_report_review_threshold_v1' LIMIT 2`)
      ).rows;
      const roles = (
        await owner.query(`SELECT rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls
        FROM pg_catalog.pg_roles WHERE rolname='circles_admin_report_threshold_reader' LIMIT 2`)
      ).rows;
      const memberships = (
        await owner.query(`SELECT r.rolname AS role_name,member.rolname AS member_name,m.admin_option,m.inherit_option,m.set_option
        FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.roleid
        JOIN pg_catalog.pg_roles member ON member.oid=m.member
        WHERE r.rolname='circles_admin_report_threshold_reader' OR member.rolname='circles_admin_report_threshold_reader' LIMIT 64`)
      ).rows;
      const functionAcl = (
        await owner.query(`SELECT pg_catalog.pg_get_userbyid(a.grantee) AS grantee,
        pg_catalog.pg_get_userbyid(a.grantor) AS grantor,a.privilege_type,a.is_grantable
        FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
        CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) a
        WHERE n.nspname='circles_admin' AND p.proname='read_mobile_report_review_threshold_v1' LIMIT 64`)
      ).rows;
      const policies = (
        await owner.query(`SELECT polname,polcmd,polpermissive,
        pg_catalog.pg_get_expr(polqual,polrelid) AS using_expression,pg_catalog.pg_get_expr(polwithcheck,polrelid) AS with_check
        FROM pg_catalog.pg_policy WHERE polrelid='circles_admin.settings'::regclass
        AND polname='circles_admin_report_threshold_reader_select' LIMIT 2`)
      ).rows;
      writeFileSync(
        join(OUT, "actual-pg17-catalog.json"),
        JSON.stringify(
          {
            identity,
            sourceSha256: SOURCE_HASH,
            installerSha256: createHash("sha256")
              .update(readFileSync(INSTALLER))
              .digest("hex"),
            functions: catalog,
            roles,
            memberships,
            functionAcl,
            policies,
          },
          null,
          2,
        ) + "\n",
      );
      return catalog;
    }
    return {
      root,
      owner,
      app,
      admin,
      db: drizzle(app, {
        schema: {
          ...coreSchema,
          ...liveSchema,
          ...sessionSchema,
          ...activitySchema,
          ...moderationSchema,
          ...mediaUploadBudgetSchema,
          ...postPublishReceiptSchema,
          ...storiesSchema,
          ...memberFeaturesSchema,
        },
      }),
      install,
      stop,
      psql,
      identity,
    };
  } catch (error) {
    writeFileSync(
      join(OUT, "logs", `failed-${marker}.txt`),
      String(error) + "\n",
    );
    try {
      await stop();
    } catch (cleanup) {
      throw new AggregateError(
        [error, cleanup],
        "G07 setup and cleanup failed",
      );
    }
    throw error;
  }
}
