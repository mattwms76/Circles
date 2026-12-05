import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";
const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
const { listModerationCases } = await import("../server/moderation-service");
const { resolveActivityTarget } = await import("../server/activity-service");
const { confirmAge } = await import("../server/age-service");

describe.skipIf(!hasSafetyPostgres)(
  "appeal queue and reviewer destination against real local PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name,role) values (1,'moderation-fixture-owner','Owner','user'),(2,'moderation-fixture-author','Author','user'),(3,'moderation-fixture-member','Member','user')`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Fixture'||i,'fixture'||i,'','' from generate_series(1,3) i`,
      );
      const now = new Date();
      const dob = new Date(
        Date.UTC(
          now.getUTCFullYear() - 30,
          now.getUTCMonth(),
          now.getUTCDate(),
        ),
      )
        .toISOString()
        .slice(0, 10);
      for (const id of [1, 2, 3]) await confirmAge(id, dob);
      await fixture.pool.query(
        `insert into circles_app.circles (id,name,description,category,image,color,"ownerId",privacy,space) values (1,'Synthetic circle','Fixture','Art','','#FFFFFF',1,'private','adult'),(2,'Foreign circle','Fixture','Art','','#FFFFFF',2,'private','adult')`,
      );
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role) values (1,1,'owner'),(1,2,'member'),(1,3,'member'),(2,2,'owner')`,
      );
      await fixture.pool.query(
        `insert into circles_app."moderationCases" (id,"circleId","sourcePostId","subjectUserId",status,"reportCount") values (1,1,101,2,'removed',1),(2,1,102,2,'removed',1),(3,1,103,2,'removed',1),(4,1,104,2,'open',1),(5,2,105,2,'removed',1)`,
      );
      await fixture.pool.query(
        `insert into circles_app."moderationAppeals" ("caseId","authorId",reason,status) values (1,2,'First pending','pending'),(2,2,'Already decided','upheld'),(3,2,'Newest pending','pending'),(5,2,'Foreign pending','pending')`,
      );
      await fixture.pool.query(
        `insert into circles_app."activityItems" (id,"recipientId",kind,"sourceId","circleId") values (1,1,'moderation_appeal_received',3,1),(2,2,'moderation_post_removed',3,1)`,
      );
    });
    it("selects persisted pending appeals, newest-ID first, without mixing resolved/open/foreign cases", async () => {
      const first = await listModerationCases(1, {
        circleId: 1,
        viewerScope: 1,
        filter: "pending_appeals",
        limit: 1,
      });
      expect(first.items.map((c) => [c.id, c.appealStatus])).toEqual([
        [3, "pending"],
      ]);
      expect(first.nextCursor).toEqual({ id: 3 });
      const second = await listModerationCases(1, {
        circleId: 1,
        viewerScope: 1,
        filter: "pending_appeals",
        limit: 1,
        cursor: first.nextCursor!,
      });
      expect(second.items.map((c) => c.id)).toEqual([1]);
      expect(second.nextCursor).toBeNull();
      expect(
        (
          await listModerationCases(1, {
            circleId: 1,
            viewerScope: 1,
            filter: "resolved",
          })
        ).items.map((c) => [c.id, c.appealStatus]),
      ).toEqual([
        [3, "pending"],
        [2, "upheld"],
        [1, "pending"],
      ]);
      await fixture.pool.query(
        `update circles_app."moderationAppeals" set status='overturned' where "caseId"=3`,
      );
      expect(
        (
          await listModerationCases(1, {
            circleId: 1,
            viewerScope: 1,
            filter: "pending_appeals",
          })
        ).items.map((c) => c.id),
      ).toEqual([1]);
    });
    it("uses the selected same-circle reviewer case destination, distinct from an author's appeal detail", async () => {
      const reviewer = await resolveActivityTarget(1, {
        viewerScope: 1,
        id: 1,
      });
      expect(reviewer.target).toEqual({
        type: "moderation_review",
        circleId: 1,
        caseId: 3,
        appealStatus: "pending",
      });
      const author = await resolveActivityTarget(2, { viewerScope: 2, id: 2 });
      expect(author.target?.type).toBe("moderation");
      await fixture.pool.query(
        `update circles_app.memberships set role='member' where "circleId"=1 and "userId"=1`,
      );
      expect(
        (await resolveActivityTarget(1, { viewerScope: 1, id: 1 })).target,
      ).toBeNull();
    });
    it("rejects members, foreign-circle reads and stale viewer affinity through the current authoritative service", async () => {
      await expect(
        listModerationCases(3, {
          circleId: 1,
          viewerScope: 3,
          filter: "pending_appeals",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        listModerationCases(1, {
          circleId: 2,
          viewerScope: 1,
          filter: "pending_appeals",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        listModerationCases(1, {
          circleId: 1,
          viewerScope: 3,
          filter: "pending_appeals",
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
  },
);
