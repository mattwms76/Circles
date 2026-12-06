import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { CirclesDatabase } from "../server/db";
import {
  createRuntimeRolePool,
  type RuntimeRolePool,
} from "../server/runtime-role-pool";
import { readFileSync } from "node:fs";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", async (original) => ({
  ...(await original<typeof import("../server/db")>()),
  getDb: async () => seam.db,
}));
vi.mock("../server/realtime-bus", () => ({ publishRealtime: vi.fn() }));
vi.mock("../server/push-notifications", () => ({ notifyUserPush: vi.fn() }));
vi.mock("../server/live-handlers-shared", () => ({
  loadLiveTransportOrNull: () => null,
}));
vi.mock("../server/live-realtime", () => ({ notifyLiveStreamEnded: vi.fn() }));
vi.mock("../server/livekit-rooms", () => ({ closeLiveKitRoom: vi.fn() }));
const { databaseSchema } = await import("../server/db");
const {
  removedContentHoldReady,
  loadTakedownHold,
  insertTakedownIfAbsent,
  assertTakedownNotPurged,
} = await import("../server/removed-content-hold");
const { purgeRemovedPost, purgeDueRemovedContent } =
  await import("../server/removed-content-purge");
const { submitModerationAppeal, decideModerationAppeal } =
  await import("../server/moderation-service");
const { takedownContent } = await import("../server/safety-service");
const { deletePost } = await import("../server/social-posts");

it("uses a fresh catalog check and case-first lifecycle without cached positive certification", () => {
  const source = readFileSync(
    new URL("../server/removed-content-hold.ts", import.meta.url),
    "utf8",
  );
  expect(source).not.toContain("let readyProbe");
  expect(source).toContain("state?.markers === 0 && state.residue === false");
  expect(source).toContain("columns=item->'columns'");
  expect(source).toContain("constraints=item->'constraints'");
});
const socket = process.env.CIRCLES_G11_TEST_SOCKET;
if (socket && !/^\/tmp\/circles-schema-b22-g11\.[A-Za-z0-9_-]+$/.test(socket))
  throw new Error("G11 requires exclusive owned Unix socket");
describe.skipIf(!socket)(
  "G11 actual source PostgreSQL consumers (acquisition/notification seams mocked; not HTTP/native)",
  () => {
    let pool: Pool;
    let runtime: RuntimeRolePool;
    let db: CirclesDatabase;
    const AUTHOR = 9102,
      OWNER = 9103,
      ADMIN = 9199,
      POST = 9100,
      CASE = 9100,
      CIRCLE = 9100;
    const q = (text: string, values: unknown[] = []) =>
      pool.query(text, values);
    beforeAll(async () => {
      const config = {
        host: socket,
        port: 55561,
        user: "fixture_superuser",
        database: "postgres",
        max: 8,
        connectionTimeoutMillis: 2000,
        query_timeout: 5000,
        options: "-c statement_timeout=5000 -c lock_timeout=2000",
      };
      pool = new Pool(config);
      expect(
        (
          await q(
            "SELECT current_setting('data_directory') AS directory,current_setting('listen_addresses') AS listen,current_setting('server_version') AS version LIMIT 1",
          )
        ).rows[0],
      ).toEqual({ directory: `${socket}/data`, listen: "", version: "17.11" });
      runtime = createRuntimeRolePool({
        ...config,
        application_name: "g11-consumer-runtime",
      });
      db = drizzle(runtime, { schema: databaseSchema });
      seam.db = db;
    });
    afterAll(async () => {
      seam.db = null;
      await runtime?.end();
      await pool?.end();
    });
    beforeEach(async () => {
      await q(
        'DELETE FROM circles_app."contentTakedowns" WHERE "targetId" BETWEEN 9100 AND 9199; DELETE FROM circles_app."safetyAdminActions" WHERE "targetId" BETWEEN 9100 AND 9199; DELETE FROM circles_app.circles WHERE id=9100; DELETE FROM circles_app.posts WHERE id BETWEEN 9100 AND 9199; DELETE FROM circles_app.users WHERE id BETWEEN 9100 AND 9199',
      );
      await q(
        `INSERT INTO circles_app.users(id,"openId",name,role) VALUES (${AUTHOR},'g11-consumer-author','Synthetic Author','user'),(${OWNER},'g11-consumer-owner','Synthetic Owner','user'),(${ADMIN},'g11-consumer-admin','Synthetic Admin','admin'); INSERT INTO circles_app."userAgeRecords"("userId","dateOfBirth",status,"verificationMethod","verificationStatus") SELECT id,'1990-01-01','accepted','synthetic','verified' FROM circles_app.users WHERE id IN (${AUTHOR},${OWNER},${ADMIN}); INSERT INTO circles_app.circles(id,name,description,category,"ownerId",space) VALUES (${CIRCLE},'Synthetic Circle','Synthetic fixture','synthetic',${OWNER},'adult'); INSERT INTO circles_app.memberships("circleId","userId",role) VALUES (${CIRCLE},${OWNER},'owner'),(${CIRCLE},${AUTHOR},'member'); INSERT INTO circles_app.posts(id,"authorId","circleId",text,space) VALUES (${POST},${AUTHOR},${CIRCLE},'retained evidence','adult'); INSERT INTO circles_app."moderationCases"(id,"circleId","postId","sourcePostId","subjectUserId",status,"reportCount") VALUES (${CASE},${CIRCLE},${POST},${POST},${AUTHOR},'removed',1); INSERT INTO circles_app."moderationActions"("caseId","reviewerId",decision,note) VALUES (${CASE},${OWNER},'remove','original immutable action')`,
      );
    });
    const remove = () =>
      db.transaction((tx) =>
        insertTakedownIfAbsent(tx, {
          targetType: "post",
          targetId: POST,
          source: "circle_moderation",
          reason: "original removal",
          takenDownBy: OWNER,
        }),
      );
    const appeal = (reason = "please reconsider") =>
      submitModerationAppeal(AUTHOR, {
        circleId: CIRCLE,
        caseId: CASE,
        viewerScope: AUTHOR,
        reason,
      });
    const holdId = async () =>
      (
        await q(
          `SELECT id FROM circles_app."contentTakedowns" WHERE "targetType"='post' AND "targetId"=${POST} LIMIT 1`,
        )
      ).rows[0].id as number;
    const expire = () =>
      q(
        `UPDATE circles_app."contentTakedowns" SET "purgeAfter"=now()-interval '1 second' WHERE "targetId"=${POST}`,
      );

    it("proves exact source catalog afresh, preserves first clock on source admin takeover", async () => {
      expect(await removedContentHoldReady(db)).toBe(true);
      await remove();
      const before = (
        await q(
          `SELECT "createdAt","purgeAfter" FROM circles_app."contentTakedowns" WHERE "targetId"=${POST} LIMIT 1`,
        )
      ).rows;
      await takedownContent(ADMIN, "post", POST, "source safety review");
      expect(
        (
          await q(
            `SELECT "createdAt","purgeAfter" FROM circles_app."contentTakedowns" WHERE "targetId"=${POST} LIMIT 1`,
          )
        ).rows,
      ).toEqual(before);
    });
    it("refuses partial/default/type/constraint/index/RLS/policy/grant drift after an earlier success", async () => {
      const mutations: [string, string][] = [
        [
          'ALTER TABLE circles_app."contentTakedowns" ALTER COLUMN "purgeAfter" DROP DEFAULT',
          'ALTER TABLE circles_app."contentTakedowns" ALTER COLUMN "purgeAfter" SET DEFAULT (now()+interval \'90 days\')',
        ],
        [
          'ALTER TABLE circles_app."contentTakedowns" ALTER COLUMN "purgedAt" TYPE timestamp',
          'ALTER TABLE circles_app."contentTakedowns" ALTER COLUMN "purgedAt" TYPE timestamptz',
        ],
        [
          'ALTER TABLE circles_app."contentTakedowns" ALTER COLUMN "purgeAfter" DROP NOT NULL',
          'ALTER TABLE circles_app."contentTakedowns" ALTER COLUMN "purgeAfter" SET NOT NULL',
        ],
        [
          'ALTER TABLE circles_app."contentTakedowns" DROP CONSTRAINT content_takedowns_purged_after_created_check',
          'ALTER TABLE circles_app."contentTakedowns" ADD CONSTRAINT content_takedowns_purged_after_created_check CHECK ("purgedAt" IS NULL OR "purgedAt">="createdAt")',
        ],
        [
          "DROP INDEX circles_app.content_takedowns_purge_due_idx",
          'CREATE INDEX content_takedowns_purge_due_idx ON circles_app."contentTakedowns"("purgeAfter") WHERE "purgedAt" IS NULL',
        ],
        [
          'ALTER TABLE circles_app."contentTakedowns" NO FORCE ROW LEVEL SECURITY',
          'ALTER TABLE circles_app."contentTakedowns" FORCE ROW LEVEL SECURITY',
        ],
        [
          'ALTER POLICY runtime_content_takedowns_policy ON circles_app."contentTakedowns" USING (false)',
          'ALTER POLICY runtime_content_takedowns_policy ON circles_app."contentTakedowns" USING (true)',
        ],
        [
          'REVOKE UPDATE ON circles_app."contentTakedowns" FROM circles_app_runtime',
          'GRANT UPDATE ON circles_app."contentTakedowns" TO circles_app_runtime',
        ],
        [
          'REVOKE USAGE ON SEQUENCE circles_app."moderationAppeals_id_seq" FROM circles_app_runtime',
          'GRANT USAGE ON SEQUENCE circles_app."moderationAppeals_id_seq" TO circles_app_runtime',
        ],
        [
          'ALTER TABLE circles_app."moderationAppeals" ALTER COLUMN reason TYPE varchar(499)',
          'ALTER TABLE circles_app."moderationAppeals" ALTER COLUMN reason TYPE varchar(500)',
        ],
        [
          'CREATE POLICY g11_unreviewed_runtime ON circles_app."contentTakedowns" FOR SELECT TO circles_app_runtime USING (true)',
          'DROP POLICY g11_unreviewed_runtime ON circles_app."contentTakedowns"',
        ],
      ];
      mutations.push([
        'GRANT SELECT (reason) ON circles_app."contentTakedowns" TO authenticated',
        'REVOKE SELECT (reason) ON circles_app."contentTakedowns" FROM authenticated',
      ]);
      for (const [mutation, restore] of mutations) {
        expect(await removedContentHoldReady(db)).toBe(true);
        await q(mutation);
        try {
          await expect(removedContentHoldReady(db)).rejects.toMatchObject({
            code: "SERVICE_UNAVAILABLE",
          });
          await expect(remove()).rejects.toMatchObject({
            code: "SERVICE_UNAVAILABLE",
          });
        } finally {
          await q(restore);
        }
        expect(await removedContentHoldReady(db)).toBe(true);
      }
    });
    it("keeps true pre-hold compatibility but refuses one-column shape without poisoning transactions", async () => {
      const client = await pool.connect();
      await client.query("BEGIN; SET LOCAL ROLE circles_app_runtime");
      try {
        // DDL belongs only to the owned fixture owner; rollback restores exact bytes.
        await client.query(
          "RESET ROLE; ALTER TABLE circles_app.\"contentTakedowns\" DROP COLUMN \"purgedAt\", DROP COLUMN \"purgeAfter\"; ALTER TABLE circles_app.\"safetyAdminActions\" DROP CONSTRAINT safety_admin_actions_action_check; ALTER TABLE circles_app.\"safetyAdminActions\" ADD CONSTRAINT safety_admin_actions_action_check CHECK (action IN ('dismiss','takedown','restore','suspend','unsuspend')); SET LOCAL ROLE circles_app_runtime",
        );
        const local = drizzle(client, { schema: databaseSchema });
        expect(await removedContentHoldReady(local)).toBe(false);
        await insertTakedownIfAbsent(local, {
          targetType: "post",
          targetId: POST,
          source: "admin",
          reason: "legacy removal",
          takenDownBy: ADMIN,
        });
        await client.query(
          'RESET ROLE; ALTER TABLE circles_app."contentTakedowns" ADD COLUMN "purgedAt" timestamptz; SET LOCAL ROLE circles_app_runtime',
        );
        await expect(removedContentHoldReady(local)).rejects.toMatchObject({
          code: "SERVICE_UNAVAILABLE",
        });
        expect(
          (await client.query("SELECT 1 AS alive LIMIT 1")).rows[0].alive,
        ).toBe(1);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });
    it("accepts one exact author appeal on database clock and keeps pending appeal past deadline", async () => {
      await remove();
      expect((await loadTakedownHold(db, "post", POST)).ready).toBe(true);
      const first = await appeal();
      expect(await appeal()).toEqual(first);
      await expect(appeal("different reason")).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await expire();
      const id = await holdId();
      expect(await db.transaction((tx) => purgeRemovedPost(tx, id))).toBe(
        "skipped",
      );
      await decideModerationAppeal(OWNER, {
        circleId: CIRCLE,
        caseId: CASE,
        viewerScope: OWNER,
        decision: "uphold",
        note: "reviewed",
      });
      expect(await db.transaction((tx) => purgeRemovedPost(tx, id))).toBe(
        "purged",
      );
      expect(await db.transaction((tx) => purgeRemovedPost(tx, id))).toBe(
        "skipped",
      );
      expect(
        (
          await q(
            `SELECT "postId","sourcePostId" FROM circles_app."moderationCases" WHERE id=${CASE} LIMIT 1`,
          )
        ).rows[0],
      ).toEqual({ postId: null, sourcePostId: POST });
      expect(
        (
          await q(
            `SELECT note FROM circles_app."moderationActions" WHERE "caseId"=${CASE} LIMIT 1`,
          )
        ).rows[0].note,
      ).toBe("original immutable action");
      expect(
        (
          await q(
            `SELECT status FROM circles_app."moderationAppeals" WHERE "caseId"=${CASE} LIMIT 1`,
          )
        ).rows[0].status,
      ).toBe("upheld");
      await expect(
        db.transaction((tx) => assertTakedownNotPurged(tx, "post", POST)),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
    it("uses wall clock after a hold lock wait, not transaction-start time", async () => {
      await remove();
      const holder = await pool.connect();
      await holder.query("BEGIN");
      await holder.query(
        `UPDATE circles_app."contentTakedowns" SET "purgeAfter"=clock_timestamp()+interval '150 milliseconds' WHERE "targetId"=${POST}`,
      );
      const pending = db.transaction((tx) =>
        loadTakedownHold(tx, "post", POST, { lock: true }),
      );
      void pending.catch(() => undefined);
      try {
        await holder.query("SELECT pg_sleep(0.3)");
        await holder.query("COMMIT");
        const state = await pending;
        expect(state.ready && state.hold?.appealOpen).toBe(false);
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
        await pending.catch(() => undefined);
      }
    });
    it("fresh capability refuses appeal retries and purge after grant loss", async () => {
      await remove();
      await appeal();
      await q(
        'REVOKE UPDATE ON circles_app."contentTakedowns" FROM circles_app_runtime',
      );
      try {
        await expect(appeal()).rejects.toMatchObject({
          code: "SERVICE_UNAVAILABLE",
        });
        await expect(
          decideModerationAppeal(OWNER, {
            circleId: CIRCLE,
            caseId: CASE,
            viewerScope: OWNER,
            decision: "uphold",
            note: "reviewed",
          }),
        ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
        await expect(purgeDueRemovedContent(db)).rejects.toMatchObject({
          code: "SERVICE_UNAVAILABLE",
        });
      } finally {
        await q(
          'GRANT UPDATE ON circles_app."contentTakedowns" TO circles_app_runtime',
        );
      }
    });
    it("purges comments and queues only unreferenced media/poster, preserving shared upload", async () => {
      const media =
          "social-encrypted/9102/51254ad6-e0ca-4991-a794-730895400bff.jpg.enc",
        poster =
          "social-encrypted/9102/7a3f3b7e-2b1c-4d7e-9f4a-0c1d2e3f4a5b.jpg.enc";
      await q(
        `DELETE FROM circles_app."mediaDeletionJobs" WHERE "storageKey" IN ('${media}','${poster}'); INSERT INTO circles_app."socialUploads"("userId","storageKey",url,"mimeType",bytes,space) VALUES (${AUTHOR},'${media}','/media/${media}','image/jpeg',1024,'adult'),(${AUTHOR},'${poster}','/media/${poster}','image/jpeg',512,'adult'); UPDATE circles_app.posts SET media='/media/${media}' WHERE id=${POST}; INSERT INTO circles_app.posts(id,"authorId",text,space,media) VALUES (9101,${AUTHOR},'independent shared reference','adult','/media/${media}'); INSERT INTO circles_app."postVideoPosters"("postId",poster) VALUES (${POST},'/media/${poster}'); INSERT INTO circles_app.comments(id,"postId","authorId",text) VALUES (9100,${POST},${OWNER},'retained comment'); INSERT INTO circles_app."contentTakedowns"("targetType","targetId",reason,source) VALUES ('comment',9100,'comment removal','moderator_removed')`,
      );
      await remove();
      await expire();
      const id = await holdId();
      expect(await db.transaction((tx) => purgeRemovedPost(tx, id))).toBe(
        "purged",
      );
      expect(
        (
          await q(
            `SELECT "storageKey",reason FROM circles_app."mediaDeletionJobs" WHERE "storageKey" IN ('${media}','${poster}') ORDER BY "storageKey" LIMIT 2`,
          )
        ).rows,
      ).toEqual([{ storageKey: poster, reason: "moderation_removed" }]);
      expect(
        (
          await q(
            `SELECT count(*)::int AS n FROM circles_app."socialUploads" WHERE "storageKey"='${media}' LIMIT 1`,
          )
        ).rows[0].n,
      ).toBe(1);
      expect(
        (
          await q(
            `SELECT "purgedAt" IS NOT NULL AS purged FROM circles_app."contentTakedowns" WHERE "targetType"='comment' AND "targetId"=9100 LIMIT 1`,
          )
        ).rows[0].purged,
      ).toBe(true);
    });
    it("rejects an appeal at/after the deadline, using database clock", async () => {
      await remove();
      await expire();
      await expect(appeal()).rejects.toMatchObject({ code: "CONFLICT" });
      expect(
        (
          await q(
            `SELECT count(*)::int AS n FROM circles_app."moderationAppeals" WHERE "caseId"=${CASE} LIMIT 1`,
          )
        ).rows[0].n,
      ).toBe(0);
    });
    it("overturn restores only circle removal, preserves admin takeover and original action", async () => {
      await remove();
      await appeal();
      await takedownContent(ADMIN, "post", POST, "independent admin hold");
      await decideModerationAppeal(OWNER, {
        circleId: CIRCLE,
        caseId: CASE,
        viewerScope: OWNER,
        decision: "overturn",
        note: "reviewed",
      });
      expect(
        (
          await q(
            `SELECT source FROM circles_app."contentTakedowns" WHERE "targetId"=${POST} LIMIT 1`,
          )
        ).rows[0].source,
      ).toBe("admin");
      expect(
        (
          await q(
            `SELECT status FROM circles_app."moderationCases" WHERE id=${CASE} LIMIT 1`,
          )
        ).rows[0].status,
      ).toBe("kept");
      expect(
        (
          await q(
            `SELECT decision FROM circles_app."moderationActions" WHERE "caseId"=${CASE} LIMIT 1`,
          )
        ).rows[0].decision,
      ).toBe("remove");
    });
    it("overturning an eligible circle hold lifts it and exact retry does not mutate later state", async () => {
      await remove();
      await appeal();
      const input = {
        circleId: CIRCLE,
        caseId: CASE,
        viewerScope: OWNER,
        decision: "overturn" as const,
        note: "reviewed",
      };
      await decideModerationAppeal(OWNER, input);
      expect(await loadTakedownHold(db, "post", POST)).toEqual({
        ready: true,
        hold: null,
      });
      await takedownContent(ADMIN, "post", POST, "later independent removal");
      await decideModerationAppeal(OWNER, input);
      expect(
        (
          await q(
            `SELECT source FROM circles_app."contentTakedowns" WHERE "targetId"=${POST} LIMIT 1`,
          )
        ).rows[0].source,
      ).toBe("admin");
    });
    it("rolls back purge/post/FK changes on source audit failure", async () => {
      await remove();
      await expire();
      const id = await holdId();
      await q(
        `CREATE FUNCTION circles_app.g11_audit_failure() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF NEW.action='purge' AND NEW."targetId"=${POST} THEN RAISE EXCEPTION 'G11_PURGE_AUDIT_FAILURE'; END IF; RETURN NEW; END $$; CREATE TRIGGER g11_audit_failure BEFORE INSERT ON circles_app."safetyAdminActions" FOR EACH ROW EXECUTE FUNCTION circles_app.g11_audit_failure()`,
      );
      try {
        await expect(
          db.transaction((tx) => purgeRemovedPost(tx, id)),
        ).rejects.toThrow();
        expect(
          (
            await q(
              `SELECT "postId" FROM circles_app."moderationCases" WHERE id=${CASE} LIMIT 1`,
            )
          ).rows[0].postId,
        ).toBe(POST);
        expect(
          (
            await q(
              `SELECT "purgedAt" FROM circles_app."contentTakedowns" WHERE id=${id} LIMIT 1`,
            )
          ).rows[0].purgedAt,
        ).toBeNull();
      } finally {
        await q(
          'DROP TRIGGER g11_audit_failure ON circles_app."safetyAdminActions"; DROP FUNCTION circles_app.g11_audit_failure()',
        );
      }
    });
    it("author hard deletion clears case FK after case/appeal locks without losing history", async () => {
      await q(
        `UPDATE circles_app."moderationCases" SET status='kept' WHERE id=${CASE}`,
      );
      await deletePost(AUTHOR, POST);
      expect(
        (
          await q(
            `SELECT "postId","sourcePostId" FROM circles_app."moderationCases" WHERE id=${CASE} LIMIT 1`,
          )
        ).rows[0],
      ).toEqual({ postId: null, sourcePostId: POST });
    });
    for (const [label, earlier, later] of [
      [
        "circle-before-case",
        `circles_app.circles WHERE id=${CIRCLE}`,
        `circles_app."moderationCases" WHERE id=${CASE}`,
      ],

      [
        "case-before-hold",
        `circles_app."moderationCases" WHERE id=${CASE}`,
        `circles_app."contentTakedowns" WHERE "targetId"=${POST}`,
      ],
      [
        "appeal-before-hold",
        `circles_app."moderationAppeals" WHERE "caseId"=${CASE}`,
        `circles_app."contentTakedowns" WHERE "targetId"=${POST}`,
      ],
      [
        "hold-before-post",
        `circles_app."contentTakedowns" WHERE "targetId"=${POST}`,
        `circles_app.posts WHERE id=${POST}`,
      ],
    ]) {
      it(`proves actual purge lock order ${label} via observed PG wait and later-row NOWAIT`, async () => {
        await remove();
        await expire();
        if (label === "appeal-before-hold")
          await q(
            `INSERT INTO circles_app."moderationAppeals"("caseId","authorId",reason,status) VALUES (${CASE},${AUTHOR},'decided appeal','upheld')`,
          );
        if (label === "circle-before-case")
          await q(
            `UPDATE circles_app.circles SET "pinnedPostId"=${POST} WHERE id=${CIRCLE}`,
          );
        const id = await holdId();
        const holder = await pool.connect();
        const probe = await pool.connect();
        await holder.query("BEGIN");
        await holder.query(`SELECT 1 FROM ${earlier} FOR UPDATE`);
        const pending = db.transaction((tx) => purgeRemovedPost(tx, id));
        void pending.catch(() => undefined);
        try {
          const deadline = Date.now() + 1200;
          let waiting = false;
          while (Date.now() < deadline) {
            const result = await q(
              "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock') AS waiting LIMIT 1",
              ["g11-consumer-runtime"],
            );
            if (result.rows[0].waiting) {
              waiting = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          expect(waiting).toBe(true);
          await probe.query("BEGIN");
          await probe.query(`SELECT 1 FROM ${later} FOR UPDATE NOWAIT`);
          await probe.query("ROLLBACK");
          await holder.query("COMMIT");
          expect(await pending).toBe("purged");
        } finally {
          await holder.query("ROLLBACK");
          await probe.query("ROLLBACK");
          holder.release();
          probe.release();
          await pending.catch(() => undefined);
        }
      });
    }
    it("maintenance purges a bounded due batch, not storage bytes", async () => {
      await remove();
      await expire();
      expect(await purgeDueRemovedContent(db, { limit: 1 })).toMatchObject({
        purged: 1,
        failed: 0,
        schema: "ready",
      });
    });
  },
);
