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

const { socialRouter } = await import("../server/social-router");
const { confirmAge } = await import("../server/age-service");

const OWNER = 1;
const MODERATOR = 2;
const AUTHOR = 3;
const MEMBER = 4;
const CIRCLE = 600;
const MEMBER_POST = 7001;
const OWN_POST = 7002;
const MEDIA = "/api/media/social-encrypted/3/evidence.jpg.enc";

function adultDob(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "social.deletePost by a circle moderator against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const caller = (id: number) =>
      socialRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });

    async function postRow(id: number) {
      const rows = await fixture.pool.query(
        `select id, media from circles_app.posts where id = $1`,
        [id],
      );
      return rows.rows[0] as { id: number; media: string | null } | undefined;
    }

    async function takedown(id: number) {
      const rows = await fixture.pool.query(
        `select reason, "takenDownBy" from circles_app."contentTakedowns"
         where "targetType" = 'post' and "targetId" = $1`,
        [id],
      );
      return rows.rows[0] as
        { reason: string; takenDownBy: number } | undefined;
    }

    beforeAll(async () => {
      // Cohort: unchanged frozen b22 source through 0060, including exact G11 catalog.
      fixture = await startSafetyPostgres("approved-products-with-old-hold");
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
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,4) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,4) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (${CIRCLE},${OWNER},'Club','x','Art','public','adult')`,
      );
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role) values (${CIRCLE},${OWNER},'owner'),(${CIRCLE},${MODERATOR},'moderator'),(${CIRCLE},${AUTHOR},'member'),(${CIRCLE},${MEMBER},'member')`,
      );
      await fixture.pool.query(
        `insert into circles_app.posts (id,"authorId","circleId",text,media,"mediaType") values (${MEMBER_POST},${AUTHOR},${CIRCLE},'member post',$1,'photo'),(${OWN_POST},${MODERATOR},${CIRCLE},'moderator post',null,'text')`,
        [MEDIA],
      );
      for (const id of [OWNER, MODERATOR, AUTHOR, MEMBER])
        await confirmAge(id, adultDob(30));
    });

    it("soft-deletes a member's post so the row and media stay as evidence", async () => {
      await caller(MODERATOR).deletePost({ postId: MEMBER_POST });

      expect(await postRow(MEMBER_POST)).toEqual({
        id: MEMBER_POST,
        media: MEDIA,
      });
      expect(await takedown(MEMBER_POST)).toEqual({
        reason: "circle_moderation",
        takenDownBy: MODERATOR,
      });
    });

    it("lets the owner soft-delete a member's post the same way", async () => {
      await caller(OWNER).deletePost({ postId: MEMBER_POST });

      expect(await postRow(MEMBER_POST)).toBeDefined();
      expect(await takedown(MEMBER_POST)).toMatchObject({
        reason: "circle_moderation",
        takenDownBy: OWNER,
      });
    });

    it("still hard-deletes a post its own author deletes", async () => {
      await caller(MODERATOR).deletePost({ postId: OWN_POST });

      expect(await postRow(OWN_POST)).toBeUndefined();
      expect(await takedown(OWN_POST)).toBeUndefined();
    });

    it("soft-deletes an author's own post when it has an open report, preserving evidence and refusing repeat resolutions", async () => {
      const { safetyRouter } = await import("../server/safety-router");
      const adminCaller = safetyRouter.createCaller({
        user: { id: OWNER, role: "admin" } as never,
        req: {} as never,
        res: {} as never,
      });
      await fixture.pool.query(
        `update circles_app.users set role = 'admin' where id = $1`,
        [OWNER],
      );
      await adminCaller.report({
        targetType: "post",
        targetId: MEMBER_POST,
        reason: "Harassment or bullying",
      });

      await caller(AUTHOR).deletePost({ postId: MEMBER_POST });

      expect(await postRow(MEMBER_POST)).toEqual({
        id: MEMBER_POST,
        media: MEDIA,
      });
      expect(await takedown(MEMBER_POST)).toEqual({
        reason: "author_deleted",
        takenDownBy: AUTHOR,
      });

      const queue = await adminCaller.adminQueue({ status: "open" });
      const reportId = queue.items[0]!.id;
      await expect(
        adminCaller.adminResolve({
          reportId,
          action: "takedown",
          note: "confirmed",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect((await adminCaller.adminQueue({ status: "open" })).items).toEqual(
        queue.items,
      );
      expect(await takedown(MEMBER_POST)).toEqual({
        reason: "author_deleted",
        takenDownBy: AUTHOR,
      });
      expect(
        (
          await fixture.pool.query(
            `select action from circles_app."safetyAdminActions" limit 10`,
          )
        ).rows,
      ).toEqual([]);
      const resolved = await adminCaller.adminResolve({
        reportId,
        action: "dismiss",
        note: "author deleted; evidence retained",
      });
      expect(resolved.status).toBe("dismissed");

      await expect(
        adminCaller.adminResolve({
          reportId,
          action: "dismiss",
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("refuses a plain member deleting someone else's post", async () => {
      await expect(
        caller(MEMBER).deletePost({ postId: MEMBER_POST }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(await postRow(MEMBER_POST)).toBeDefined();
      expect(await takedown(MEMBER_POST)).toBeUndefined();
    });
  },
);
