import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { CirclesDatabase } from "../server/db";
import {
  createRuntimeRolePool,
  type RuntimeRolePool,
} from "../server/runtime-role-pool";

// Only database acquisition/external realtime are mocked. Source transactions,
// takedown/hold/media predicates and PostgreSQL are real; no HTTP/native proof.
const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/db")>()),
  getDb: async () => seam.db,
}));
vi.mock("../server/live-handlers-shared", () => ({
  loadLiveTransportOrNull: () => null,
}));
vi.mock("../server/live-realtime", () => ({ notifyLiveStreamEnded: vi.fn() }));
vi.mock("../server/realtime-bus", () => ({ publishRealtime: vi.fn() }));
vi.mock("../server/livekit-rooms", () => ({ closeLiveKitRoom: vi.fn() }));
const { takedownContent, resolveSafetyReport } =
  await import("../server/safety-service");
const { resetRemovedContentHoldProbe } =
  await import("../server/removed-content-hold");
const { isAuthorizedSocialMedia } =
  await import("../server/_core/storageProxy");
const { databaseSchema } = await import("../server/db");

it("keeps standalone source authority and lifecycle ordering explicit", () => {
  const source = readFileSync(
    new URL("../server/safety-service.ts", import.meta.url),
    "utf8",
  );
  expect(source).toContain("await lockSafetyAdmin(tx, adminId)");
  expect(source).toContain("order by appeal.id for update of appeal");
  expect(source).toContain("Author-deleted content cannot be taken down");
  expect(source).toContain("Report target changed during review");
});

const socket = process.env.CIRCLES_G10_TEST_SOCKET;
if (socket && !/^\/tmp\/circles-schema-b22-g10\.[A-Za-z0-9_-]+$/.test(socket)) {
  throw new Error("G10 requires the exclusive owned local Unix socket");
}

describe.skipIf(!socket)(
  "G10 actual source-service SQL (not HTTP/native/storage delivery)",
  () => {
    let pool: Pool;
    let runtimeDb: CirclesDatabase;
    let runtime: RuntimeRolePool;
    const ADMIN = 8199;
    const AUTHOR = 8102;
    const VIEWER = 8103;
    const POST = 8100;
    const KEY = "g10/synthetic-image";
    const q = (text: string, values: unknown[] = []) =>
      pool.query(text, values);

    beforeAll(async () => {
      pool = new Pool({
        host: socket,
        port: 55561,
        user: "fixture_superuser",
        database: "postgres",
        max: 8,
        connectionTimeoutMillis: 2000,
        query_timeout: 5000,
        options: "-c statement_timeout=5000 -c lock_timeout=2000",
      });
      const facts = await q(
        "SELECT current_setting('data_directory') AS directory,current_setting('server_version') AS version,current_setting('listen_addresses') AS listen LIMIT 1",
      );
      expect(facts.rows[0]).toEqual({
        directory: `${socket}/data`,
        version: "17.11",
        listen: "",
      });
      runtime = createRuntimeRolePool({
        host: socket,
        port: 55561,
        user: "fixture_superuser",
        database: "postgres",
        max: 8,
        connectionTimeoutMillis: 2000,
        query_timeout: 5000,
        options: "-c statement_timeout=5000 -c lock_timeout=2000",
      });
      runtimeDb = drizzle(runtime, {
        schema: databaseSchema,
      });
      seam.db = runtimeDb;
    });
    afterAll(async () => {
      seam.db = null;
      await runtime?.end();
      await pool?.end();
    });
    beforeEach(async () => {
      resetRemovedContentHoldProbe();
      await q(
        'DELETE FROM circles_app."contentTakedowns" WHERE "targetId" BETWEEN 8100 AND 8199',
      );
      await q(
        'DELETE FROM circles_app."safetyReports" WHERE "targetId" BETWEEN 8100 AND 8199',
      );
      await q(
        'DELETE FROM circles_app."safetyAdminActions" WHERE "targetId" BETWEEN 8100 AND 8199',
      );
      await q("DELETE FROM circles_app.circles WHERE id=8100");
      await q("DELETE FROM circles_app.posts WHERE id BETWEEN 8100 AND 8199");
      await q("DELETE FROM circles_app.users WHERE id BETWEEN 8100 AND 8199");
      await q(
        `INSERT INTO circles_app.users(id,"openId",name,role) VALUES (${ADMIN},'g10-consumer-admin','Synthetic Admin','admin'),(${AUTHOR},'g10-consumer-author','Synthetic Author','user'),(${VIEWER},'g10-consumer-viewer','Synthetic Viewer','user')`,
      );
      await q(
        `INSERT INTO circles_app.circles(id,name,description,category,"ownerId") VALUES (8100,'Synthetic Circle','Synthetic fixture','synthetic',${AUTHOR})`,
      );
      await q(
        `INSERT INTO circles_app.posts(id,"authorId",text,space,media) VALUES (${POST},${AUTHOR},'retained post','adult','/media/${KEY}')`,
      );
      await q(
        `INSERT INTO circles_app."safetyReports"("reporterId","subjectUserId","targetType","targetId",reason) VALUES (${VIEWER},${AUTHOR},'post',${POST},'synthetic review'),(${VIEWER},${AUTHOR},'comment',${POST},'other target kind')`,
      );
    });

    it("retains the post, closes only matching reports and appends source safety audit", async () => {
      await expect(
        takedownContent(ADMIN, "post", POST, "  source review  "),
      ).resolves.toEqual({ success: true });
      expect(
        (
          await q(
            `SELECT source,reason,"takenDownBy","purgeAfter"="createdAt"+interval '90 days' AS clock FROM circles_app."contentTakedowns" WHERE "targetId"=${POST} LIMIT 1`,
          )
        ).rows,
      ).toEqual([
        {
          source: "admin",
          reason: "source review",
          takenDownBy: ADMIN,
          clock: true,
        },
      ]);
      expect(
        (
          await q(
            `SELECT status FROM circles_app."safetyReports" WHERE "targetId"=${POST} ORDER BY "targetType" LIMIT 2`,
          )
        ).rows,
      ).toEqual([{ status: "open" }, { status: "actioned" }]);
      expect(
        (
          await q(
            `SELECT count(*)::int AS n FROM circles_app.posts WHERE id=${POST} LIMIT 1`,
          )
        ).rows[0].n,
      ).toBe(1);
      expect(
        (
          await q(
            `SELECT action,"reportId" FROM circles_app."safetyAdminActions" WHERE "targetId"=${POST} LIMIT 1`,
          )
        ).rows,
      ).toEqual([{ action: "takedown", reportId: null }]);
    });

    it("refuses a demoted source actor inside standalone mutation", async () => {
      await q(`UPDATE circles_app.users SET role='user' WHERE id=${ADMIN}`);
      await expect(
        takedownContent(ADMIN, "post", POST, "source review"),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(
        (
          await q(
            `SELECT count(*)::int AS n FROM circles_app."contentTakedowns" WHERE "targetId"=${POST} LIMIT 1`,
          )
        ).rows[0].n,
      ).toBe(0);
    });

    it("takes over circle removal without rewriting its clock, case, action or appeal", async () => {
      await q(
        `UPDATE circles_app.posts SET "circleId"=8100 WHERE id=${POST}; INSERT INTO circles_app."moderationCases"(id,"circleId","postId","sourcePostId","subjectUserId",status,"reportCount") VALUES (8100,8100,${POST},${POST},${AUTHOR},'removed',1); INSERT INTO circles_app."moderationActions"("caseId","reviewerId",decision,note) VALUES (8100,${VIEWER},'remove','original decision'); INSERT INTO circles_app."moderationAppeals"("caseId","authorId",reason) VALUES (8100,${AUTHOR},'original appeal'); INSERT INTO circles_app."contentTakedowns"("targetType","targetId",reason,source,"createdAt","purgeAfter") VALUES ('post',${POST},'original removal','circle_moderation','2026-01-01Z','2026-04-01Z')`,
      );
      const before = (
        await q(
          'SELECT row_to_json(c) AS record FROM circles_app."moderationCases" c WHERE id=8100 LIMIT 1',
        )
      ).rows;
      await takedownContent(ADMIN, "post", POST, "source review");
      expect(
        (
          await q(
            `SELECT source,"createdAt"='2026-01-01Z' AS created,"purgeAfter"='2026-04-01Z' AS due FROM circles_app."contentTakedowns" WHERE "targetId"=${POST} LIMIT 1`,
          )
        ).rows,
      ).toEqual([{ source: "admin", created: true, due: true }]);
      expect(
        (
          await q(
            'SELECT row_to_json(c) AS record FROM circles_app."moderationCases" c WHERE id=8100 LIMIT 1',
          )
        ).rows,
      ).toEqual(before);
      expect(
        (
          await q(
            'SELECT note FROM circles_app."moderationActions" WHERE "caseId"=8100 LIMIT 1',
          )
        ).rows[0].note,
      ).toBe("original decision");
      expect(
        (
          await q(
            'SELECT reason,status FROM circles_app."moderationAppeals" WHERE "caseId"=8100 LIMIT 1',
          )
        ).rows,
      ).toEqual([{ reason: "original appeal", status: "pending" }]);
    });

    it("refuses author deletion, purged tombstones and missing posts without audit", async () => {
      await q(
        `INSERT INTO circles_app."contentTakedowns"("targetType","targetId",reason,source) VALUES ('post',${POST},'author deleted','author_deleted')`,
      );
      await expect(
        takedownContent(ADMIN, "post", POST, "source review"),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await q(
        `UPDATE circles_app."contentTakedowns" SET source='admin',"purgedAt"=now() WHERE "targetId"=${POST}`,
      );
      await expect(
        takedownContent(ADMIN, "post", POST, "source review"),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(
        takedownContent(ADMIN, "post", 8198, "source review"),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(
        (
          await q(
            `SELECT count(*)::int AS n FROM circles_app."safetyAdminActions" WHERE "targetId" BETWEEN 8100 AND 8199 LIMIT 1`,
          )
        ).rows[0].n,
      ).toBe(0);
      expect(
        (
          await q(
            'SELECT count(*)::int AS n FROM circles_app."contentTakedowns" WHERE "targetId"=8198 LIMIT 1',
          )
        ).rows[0].n,
      ).toBe(0);
    });

    it("resolves a post report with lifecycle-before-report locks and linked safety audit", async () => {
      const report = (
        await q(
          `SELECT id FROM circles_app."safetyReports" WHERE "targetType"='post' AND "targetId"=${POST} LIMIT 1`,
        )
      ).rows[0];
      await expect(
        resolveSafetyReport(ADMIN, { reportId: report.id, action: "takedown" }),
      ).resolves.toEqual({ status: "actioned" });
      expect(
        (
          await q(
            `SELECT "reportId" FROM circles_app."safetyAdminActions" WHERE "targetId"=${POST} LIMIT 1`,
          )
        ).rows[0].reportId,
      ).toBe(report.id);
      await expect(
        resolveSafetyReport(ADMIN, { reportId: report.id, action: "takedown" }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("rolls back post hold/report effects on source audit failure", async () => {
      await q(
        `CREATE FUNCTION circles_app.g10_consumer_audit_failure() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF NEW."targetId"=${POST} THEN RAISE EXCEPTION 'G10_CONSUMER_AUDIT_FAILURE'; END IF; RETURN NEW; END $$; CREATE TRIGGER g10_consumer_audit_failure BEFORE INSERT ON circles_app."safetyAdminActions" FOR EACH ROW EXECUTE FUNCTION circles_app.g10_consumer_audit_failure()`,
      );
      try {
        await expect(
          takedownContent(ADMIN, "post", POST, "source review"),
        ).rejects.toThrow();
        expect(
          (
            await q(
              `SELECT count(*)::int AS n FROM circles_app."contentTakedowns" WHERE "targetId"=${POST} LIMIT 1`,
            )
          ).rows[0].n,
        ).toBe(0);
        expect(
          (
            await q(
              `SELECT status FROM circles_app."safetyReports" WHERE "targetType"='post' AND "targetId"=${POST} LIMIT 1`,
            )
          ).rows[0].status,
        ).toBe("open");
      } finally {
        await q(
          'DROP TRIGGER g10_consumer_audit_failure ON circles_app."safetyAdminActions"; DROP FUNCTION circles_app.g10_consumer_audit_failure()',
        );
      }
    });

    it("preserves honest media semantics: other viewer loses sole reference, uploader and shared references remain eligible", async () => {
      await q(
        `INSERT INTO circles_app."userAgeRecords"("userId","dateOfBirth",status,"verificationMethod","verificationStatus") VALUES (${AUTHOR},'1990-01-01','accepted','synthetic','verified'),(${VIEWER},'1992-01-01','accepted','synthetic','verified'); INSERT INTO circles_app."socialUploads"("userId","storageKey",url,"mimeType",bytes,space) VALUES (${AUTHOR},'${KEY}','/media/${KEY}','image/jpeg',1024,'adult')`,
      );
      expect(
        await isAuthorizedSocialMedia(runtimeDb, KEY, VIEWER),
      ).not.toBeNull();
      await takedownContent(ADMIN, "post", POST, "source review");
      expect(await isAuthorizedSocialMedia(runtimeDb, KEY, VIEWER)).toBeNull();
      expect(
        await isAuthorizedSocialMedia(runtimeDb, KEY, AUTHOR),
      ).not.toBeNull();
      await q(
        `INSERT INTO circles_app.posts(id,"authorId",text,space,media) VALUES (8101,${AUTHOR},'shared unremoved reference','adult','/media/${KEY}')`,
      );
      expect(
        await isAuthorizedSocialMedia(runtimeDb, KEY, VIEWER),
      ).not.toBeNull();
      expect(await isAuthorizedSocialMedia(runtimeDb, KEY, null)).toBeNull();
    });
  },
);
