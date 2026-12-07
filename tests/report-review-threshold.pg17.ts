import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import {
  readCurrentOpenReportCounts,
  readCurrentReportReviewThreshold,
} from "../server/report-review-threshold";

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
import * as coreSchema from "../drizzle/schema";
import * as liveSchema from "../drizzle/live-schema";
import * as sessionSchema from "../drizzle/session-schema";
import * as activitySchema from "../drizzle/activity-schema";
import * as moderationSchema from "../drizzle/moderation-schema";
import * as mediaUploadBudgetSchema from "../drizzle/media-upload-budget-schema";
import * as postPublishReceiptSchema from "../drizzle/post-publish-receipt-schema";
import * as storiesSchema from "../drizzle/stories-schema";
import * as memberFeaturesSchema from "../drizzle/member-features-schema";

const BIN = "/home/ubuntu/pg17/bin";
const APP_ROOT = resolve(import.meta.dirname, "..");
const SOURCE = join(
  APP_ROOT,
  "tests/fixtures/circles-source-b22afaf8-schema.sql",
);
const INSTALLER = join(
  dirname(APP_ROOT),
  "Circles-Admin/integration/prepared-approved-products-20261205/007_report_review_threshold.sql",
);
const SOURCE_HASH =
  "3e1c8a3dcdd704da0857ac449547890f272449da84ecc120359393e8a1d3fbfa";
const clean = {
  NODE_ENV: "test" as const,
  PATH: `${BIN}:/usr/bin:/bin`,
  LANG: "C.UTF-8",
  HOME: "/tmp",
  PGPASSFILE: "/dev/null",
  PGSERVICEFILE: "/dev/null",
  LD_LIBRARY_PATH: "/home/ubuntu/pg17/lib",
};

async function startReportThresholdPostgres() {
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
        fixtureImplementation: import.meta.url,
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
      evidenceRoot: OUT,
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

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../server/db", () => ({ getDb: mocks.getDb }));
const { listModerationCases, getModerationCaseDetail } =
  await import("../server/moderation-service");
const { recordModerationReport } = await import("../server/moderation-events");
// Test-only sibling proof, not a consumer runtime/Admin dependency.
const helperPath = new URL(
  "../../Circles-Admin/server/admin/report-review-threshold.ts",
  import.meta.url,
).pathname;
const { readReportReviewThresholdReadiness } = await import(helperPath);
let fixture: Awaited<ReturnType<typeof startReportThresholdPostgres>>;
let root: string;
let exactDefinition: string;
let exactBody: string;
const scope = { circleId: 7100, viewerScope: 7101 };
const queue = () => listModerationCases(7101, { ...scope, filter: "open" });
const optionalRead = () =>
  fixture.db.transaction(async (tx) => {
    const threshold = await readCurrentReportReviewThreshold(tx);
    const continued = await tx.execute(sql`SELECT 1 AS continued LIMIT 1`);
    expect(continued.rows[0]).toEqual({ continued: 1 });
    return threshold;
  });

describe("G07 actual no-TCP PG17 unchanged source and prepared reader", () => {
  beforeAll(async () => {
    fixture = await startReportThresholdPostgres();
    root = fixture.root;
    mocks.getDb.mockResolvedValue(fixture.db);
    await fixture.owner
      .query(`INSERT INTO circles_app.users(id,"openId",name,role) VALUES
      (7101,'g07-owner','Synthetic Owner','user'),(7102,'g07-author','Synthetic Author','user'),
      (7103,'g07-reporter-a','Synthetic A','user'),(7104,'g07-reporter-b','Synthetic B','user'),(7105,'g07-reporter-c','Synthetic C','user');
      INSERT INTO circles_app."userAgeRecords"("userId","dateOfBirth",status,"verificationMethod","verificationStatus")
      SELECT id,'1990-01-01','accepted','synthetic','verified' FROM circles_app.users WHERE id BETWEEN 7101 AND 7105;
      INSERT INTO circles_app.circles(id,name,description,category,"ownerId",space) VALUES(7100,'Synthetic G07','Synthetic','synthetic',7101,'adult');
      INSERT INTO circles_app.memberships("circleId","userId",role) VALUES(7100,7101,'owner'),(7100,7102,'member'),(7100,7103,'member'),(7100,7104,'member'),(7100,7105,'member');
      INSERT INTO circles_app.posts(id,"authorId","circleId",text,space) VALUES(7100,7102,7100,'Preserved source content','adult');
      INSERT INTO circles_app.reports("postId","reporterId",reason) VALUES(7100,7103,'Synthetic reason');
      INSERT INTO circles_app."moderationCases"(id,"circleId","postId","sourcePostId","subjectUserId",status,"reportCount") VALUES(7100,7100,NULL,7100,7102,'open',99);`);
  }, 120_000);
  afterAll(async () => {
    if (fixture) {
      try {
        await fixture.stop();
      } finally {
        expect(existsSync(root)).toBe(false);
      }
    }
  }, 30_000);
  it("absent helper leaves authorized queue/detail readable with explicit null, not legacy3", async () => {
    expect((await queue()).items[0]).toMatchObject({
      reviewRequired: null,
      reviewThreshold: null,
      currentOpenReportCount: 1,
      reportCount: 99,
      status: "open",
    });
    expect(
      (await getModerationCaseDetail(7101, { ...scope, caseId: 7100 })).item
        .reviewRequired,
    ).toBeNull();
    expect(
      (await readReportReviewThresholdReadiness(fixture.admin)).ready,
    ).toBe(false);
  });
  it("replays actual installer as NOSUPERUSER owner and records actual catalog", async () => {
    const inputs = JSON.parse(
      readFileSync(join(fixture.evidenceRoot, "inputs.json"), "utf8"),
    );
    expect(inputs.source).toBe(
      new URL("./fixtures/circles-source-b22afaf8-schema.sql", import.meta.url)
        .pathname,
    );
    expect(inputs.installer).toBe(
      new URL(
        "../../Circles-Admin/integration/prepared-approved-products-20261205/007_report_review_threshold.sql",
        import.meta.url,
      ).pathname,
    );
    expect(fixture.evidenceRoot).not.toMatch(
      /circles-approved-products\/(?:G07|REVIEW-G07)(?:\/|$)/,
    );
    const catalog = await fixture.install();
    exactDefinition = catalog[0].definition;
    exactBody = catalog[0].prosrc;
    expect(catalog).toHaveLength(1);
    expect(catalog[0]).toMatchObject({
      owner: "circles_admin_report_threshold_reader",
      result: "integer",
      arguments: "",
      provolatile: "v",
      prosecdef: true,
    });
  });
  it("certifies the exact installed helper/ACL independently from G06", async () => {
    expect(
      await readReportReviewThresholdReadiness(fixture.admin),
    ).toMatchObject({ ready: true, threshold: 3, issues: [] });
    expect((await queue()).items[0].reviewRequired).toBe(false);
  });
  it("refuses a changed body returning valid 7 with the same signature, then restores the exact reader", async () => {
    try {
      await fixture.owner.query(
        exactDefinition.replace(exactBody, "\nBEGIN RETURN 7; END;\n"),
      );
      const scalar = await fixture.app.query(
        `SELECT circles_admin.read_mobile_report_review_threshold_v1() AS threshold LIMIT 1`,
      );
      expect(scalar.rows[0]).toEqual({ threshold: 7 });
      expect(await optionalRead()).toBeNull();
      expect((await queue()).items[0]).toMatchObject({
        reviewRequired: null,
        reviewThreshold: null,
        currentOpenReportCount: 1,
        status: "open",
      });
      expect(
        (await readReportReviewThresholdReadiness(fixture.admin)).ready,
      ).toBe(false);
    } finally {
      await fixture.owner.query(exactDefinition);
    }
    expect(await optionalRead()).toBe(3);
    expect((await queue()).items[0]).toMatchObject({
      reviewThreshold: 3,
      reviewRequired: false,
    });
  });
  it("refuses a same-name overload before invocation and accepts its removal", async () => {
    try {
      await fixture.owner.query(
        `CREATE FUNCTION circles_admin.read_mobile_report_review_threshold_v1(integer) RETURNS integer LANGUAGE sql AS 'SELECT 7';`,
      );
      expect(await optionalRead()).toBeNull();
    } finally {
      await fixture.owner.query(
        `DROP FUNCTION circles_admin.read_mobile_report_review_threshold_v1(integer);`,
      );
    }
    expect(await optionalRead()).toBe(3);
  });
  it.each([
    [
      "function owner",
      `ALTER FUNCTION circles_admin.read_mobile_report_review_threshold_v1() OWNER TO postgres;`,
      `ALTER FUNCTION circles_admin.read_mobile_report_review_threshold_v1() OWNER TO circles_admin_report_threshold_reader;`,
    ],
    [
      "function search_path",
      `ALTER FUNCTION circles_admin.read_mobile_report_review_threshold_v1() SET search_path=pg_catalog;`,
      `ALTER FUNCTION circles_admin.read_mobile_report_review_threshold_v1() SET search_path=pg_catalog,circles_admin;`,
    ],
    [
      "reader LOGIN",
      `ALTER ROLE circles_admin_report_threshold_reader LOGIN;`,
      `ALTER ROLE circles_admin_report_threshold_reader NOLOGIN;`,
    ],
    [
      "reader table grant",
      `GRANT SELECT ON circles_admin.settings TO circles_admin_report_threshold_reader;`,
      `REVOKE SELECT ON circles_admin.settings FROM circles_admin_report_threshold_reader;
       GRANT SELECT(singleton,value) ON circles_admin.settings TO circles_admin_report_threshold_reader;`,
    ],
    [
      "reader column grant option",
      `GRANT SELECT(value) ON circles_admin.settings TO circles_admin_report_threshold_reader WITH GRANT OPTION;`,
      `REVOKE GRANT OPTION FOR SELECT(value) ON circles_admin.settings FROM circles_admin_report_threshold_reader;`,
    ],
    [
      "reader schema CREATE",
      `GRANT CREATE ON SCHEMA circles_admin TO circles_admin_report_threshold_reader;`,
      `REVOKE CREATE ON SCHEMA circles_admin FROM circles_admin_report_threshold_reader;`,
    ],
    [
      "reader membership",
      `GRANT circles_admin_report_threshold_reader TO circles_app_runtime WITH INHERIT FALSE, SET TRUE;`,
      `REVOKE circles_admin_report_threshold_reader FROM circles_app_runtime;`,
    ],
    [
      "reader policy",
      `ALTER POLICY circles_admin_report_threshold_reader_select ON circles_admin.settings USING (true);`,
      `ALTER POLICY circles_admin_report_threshold_reader_select ON circles_admin.settings USING (singleton = true);`,
    ],
    [
      "settings forced RLS",
      `ALTER TABLE circles_admin.settings NO FORCE ROW LEVEL SECURITY;`,
      `ALTER TABLE circles_admin.settings FORCE ROW LEVEL SECURITY;`,
    ],
    [
      "app raw settings column grant",
      `GRANT SELECT(value) ON circles_admin.settings TO circles_app_runtime;`,
      `REVOKE SELECT(value) ON circles_admin.settings FROM circles_app_runtime;`,
    ],
  ])(
    "refuses actual %s contract drift and reads after restoration",
    async (_name, drift, restore) => {
      try {
        await fixture.owner.query(drift);
        expect(await optionalRead()).toBeNull();
      } finally {
        await fixture.owner.query(restore);
      }
      expect(await optionalRead()).toBe(3);
    },
  );
  it("a successful actual empty grouped query certifies zero rather than unavailable", async () => {
    await fixture.db.transaction(async (tx) => {
      expect(
        await readCurrentOpenReportCounts(tx, [
          { sourcePostId: 7199, status: "open" },
        ]),
      ).toEqual(new Map([[7199, 0]]));
    });
  });
  it("uses fresh threshold values and current source counts not historical count", async () => {
    await fixture.owner.query(
      `UPDATE circles_admin.settings SET value=jsonb_set(value,'{reportThreshold}','1');`,
    );
    expect((await queue()).items[0]).toMatchObject({
      reviewRequired: true,
      reviewThreshold: 1,
      currentOpenReportCount: 1,
      reportCount: 99,
      status: "open",
    });
    await fixture.owner.query(
      `UPDATE circles_admin.settings SET value=jsonb_set(value,'{reportThreshold}','2');`,
    );
    expect(
      (await getModerationCaseDetail(7101, { ...scope, caseId: 7100 })).item,
    ).toMatchObject({
      reviewRequired: false,
      reviewThreshold: 2,
      currentOpenReportCount: 1,
    });
    expect(
      (
        await fixture.owner.query(
          `SELECT text FROM circles_app.posts WHERE id=7100 LIMIT 1`,
        )
      ).rows[0].text,
    ).toBe("Preserved source content");
    expect(
      (
        await fixture.owner.query(
          `SELECT id FROM circles_app."contentTakedowns" WHERE "targetType"='post' AND "targetId"=7100 LIMIT 1`,
        )
      ).rows,
    ).toHaveLength(0);
  });
  it("re-report replaces one unique contribution; new reporter crosses threshold without decision", async () => {
    await fixture.db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO circles_app.reports("postId","reporterId",reason) VALUES(7100,7103,'Changed reason') ON CONFLICT("postId","reporterId") DO UPDATE SET reason=EXCLUDED.reason`,
      );
      await recordModerationReport(tx, {
        circleId: 7100,
        postId: 7100,
        subjectUserId: 7102,
      });
    });
    expect((await queue()).items[0]).toMatchObject({
      reviewRequired: false,
      currentOpenReportCount: 1,
      reportCount: 1,
      status: "open",
    });
    await fixture.db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO circles_app.reports("postId","reporterId",reason) VALUES(7100,7104,'Synthetic reason')`,
      );
      await recordModerationReport(tx, {
        circleId: 7100,
        postId: 7100,
        subjectUserId: 7102,
      });
    });
    const row = (await queue()).items[0];
    expect(row).toMatchObject({
      reviewRequired: true,
      currentOpenReportCount: 2,
      reportCount: 2,
      status: "open",
    });
    expect(
      (
        await fixture.owner.query(
          `SELECT id FROM circles_app."moderationActions" WHERE "caseId"=7100 LIMIT 1`,
        )
      ).rows,
    ).toHaveLength(0);
  });
  it("reporter cascade deletion changes current flag without mutating stale aggregate", async () => {
    await fixture.owner.query(`DELETE FROM circles_app.users WHERE id=7104;`);
    expect((await queue()).items[0]).toMatchObject({
      reviewRequired: false,
      currentOpenReportCount: 1,
      reportCount: 2,
    });
  });
  it("final case never reopens on later reports or lower threshold", async () => {
    await fixture.owner
      .query(`UPDATE circles_app."moderationCases" SET status='kept',"resolvedAt"=now(),"postId"=NULL WHERE id=7100;
      INSERT INTO circles_app."moderationActions"("caseId","reviewerId",decision,note) VALUES(7100,7101,'keep','Immutable decision');
      UPDATE circles_admin.settings SET value=jsonb_set(value,'{reportThreshold}','1');`);
    await fixture.db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO circles_app.reports("postId","reporterId",reason) VALUES(7100,7105,'Later report')`,
      );
      await recordModerationReport(tx, {
        circleId: 7100,
        postId: 7100,
        subjectUserId: 7102,
      });
    });
    expect(
      (await listModerationCases(7101, { ...scope, filter: "resolved" }))
        .items[0],
    ).toMatchObject({
      status: "kept",
      reviewRequired: false,
      canResolve: false,
      currentOpenReportCount: null,
    });
    expect(
      (
        await fixture.owner.query(
          `SELECT decision,note FROM circles_app."moderationActions" WHERE "caseId"=7100 LIMIT 1`,
        )
      ).rows[0],
    ).toEqual({ decision: "keep", note: "Immutable decision" });
  });
  it("app-only execution cannot project raw settings or mutate control plane", async () => {
    expect(
      (
        await fixture.app.query(
          `SELECT circles_admin.read_mobile_report_review_threshold_v1() AS threshold LIMIT 1`,
        )
      ).rows[0].threshold,
    ).toBe(1);
    await expect(
      fixture.app.query(`SELECT value FROM circles_admin.settings LIMIT 1`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      fixture.app.query(`UPDATE circles_admin.settings SET value='{}'`),
    ).rejects.toThrow(/permission denied/);
    for (const role of ["circles_admin_runtime", "anon", "authenticated"]) {
      const client = await fixture.owner.connect();
      try {
        await client.query(`SET ROLE ${role}`);
        await expect(
          client.query(
            `SELECT circles_admin.read_mobile_report_review_threshold_v1() LIMIT 1`,
          ),
        ).rejects.toThrow(/permission denied/);
      } finally {
        await client.query("RESET ROLE");
        client.release();
      }
    }
  });
  it("ACL drift fails enablement, and optional read error recovers its transaction", async () => {
    await fixture.owner.query(
      `REVOKE EXECUTE ON FUNCTION circles_admin.read_mobile_report_review_threshold_v1() FROM circles_app_runtime;`,
    );
    expect(
      (await readReportReviewThresholdReadiness(fixture.admin)).ready,
    ).toBe(false);
    await fixture.db.transaction(async (tx) => {
      expect(await readCurrentReportReviewThreshold(tx)).toBeNull();
      const result = await tx.execute(sql`SELECT 1 AS continued LIMIT 1`);
      expect(result.rows[0]).toMatchObject({ continued: 1 });
    });
    await fixture.owner.query(
      `GRANT EXECUTE ON FUNCTION circles_admin.read_mobile_report_review_threshold_v1() TO circles_app_runtime;`,
    );
  });
  it("rejects missing owner EXECUTE or extra public-facing grants in actual ACL", async () => {
    await fixture.owner.query(
      `REVOKE EXECUTE ON FUNCTION circles_admin.read_mobile_report_review_threshold_v1() FROM circles_admin_report_threshold_reader;`,
    );
    expect(
      (await readReportReviewThresholdReadiness(fixture.admin)).ready,
    ).toBe(false);
    expect(await optionalRead()).toBeNull();
    await fixture.owner
      .query(`GRANT EXECUTE ON FUNCTION circles_admin.read_mobile_report_review_threshold_v1() TO circles_admin_report_threshold_reader;
      GRANT EXECUTE ON FUNCTION circles_admin.read_mobile_report_review_threshold_v1() TO authenticated;`);
    expect(
      (await readReportReviewThresholdReadiness(fixture.admin)).ready,
    ).toBe(false);
    expect(await optionalRead()).toBeNull();
    await fixture.owner.query(
      `REVOKE EXECUTE ON FUNCTION circles_admin.read_mobile_report_review_threshold_v1() FROM authenticated;`,
    );
    expect(
      (await readReportReviewThresholdReadiness(fixture.admin)).ready,
    ).toBe(true);
    expect(await optionalRead()).toBe(1);
  });
  it("rejects actual strict, parallel, leakproof or cost definition drift", async () => {
    for (const [drift, restore] of [
      ["STRICT", "CALLED ON NULL INPUT"],
      ["PARALLEL SAFE", "PARALLEL UNSAFE"],
      ["LEAKPROOF", "NOT LEAKPROOF"],
      ["COST 101", "COST 100"],
    ]) {
      await fixture.owner.query(
        `ALTER FUNCTION circles_admin.read_mobile_report_review_threshold_v1() ${drift};`,
      );
      expect(
        (await readReportReviewThresholdReadiness(fixture.admin)).ready,
      ).toBe(false);
      expect(await optionalRead()).toBeNull();
      await fixture.owner.query(
        `ALTER FUNCTION circles_admin.read_mobile_report_review_threshold_v1() ${restore};`,
      );
      expect(
        (await readReportReviewThresholdReadiness(fixture.admin)).ready,
      ).toBe(true);
      expect(await optionalRead()).toBe(1);
    }
  });
  it("repeatable snapshot or decimal raw value is unavailable, never default3", async () => {
    const client = await fixture.app.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      expect(
        (
          await client.query(
            `SELECT circles_admin.read_mobile_report_review_threshold_v1() AS threshold LIMIT 1`,
          )
        ).rows[0].threshold,
      ).toBeNull();
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    await expect(
      fixture.owner.query(
        `UPDATE circles_admin.settings SET value=jsonb_set(value,'{reportThreshold}','3.0');`,
      ),
    ).rejects.toThrow(/invalid input syntax/);
    await fixture.owner.query(
      `UPDATE circles_admin.settings SET value=value-'reportThreshold';`,
    );
    expect(
      (
        await fixture.app.query(
          `SELECT circles_admin.read_mobile_report_review_threshold_v1() AS threshold LIMIT 1`,
        )
      ).rows[0].threshold,
    ).toBeNull();
    expect(
      await readReportReviewThresholdReadiness(fixture.admin),
    ).toMatchObject({ ready: false, threshold: null });
    expect(await optionalRead()).toBeNull();
  });
});
