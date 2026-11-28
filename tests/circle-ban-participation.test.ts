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
  SAFETY_FIXTURE_MIGRATIONS,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { confirmAge } = await import("../server/age-service");
const { socialRouter } = await import("../server/social-router");
const { liveRouter } = await import("../server/live-router");

function dobYearsAgo(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

/**
 * Removal from a public circle is a ban (0047). Public circles let any visitor react to and comment
 * on posts, so the ban must also stop a removed member from doing exactly that, or a moderator's
 * removal does nothing to stop the person they removed from continuing in the same threads.
 */
describe.skipIf(!hasSafetyPostgres)(
  "A banned person cannot keep participating in a public circle",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const social = (id: number) =>
      socialRouter.createCaller({
        user: { id, role: "user" } as never,
        req: {} as never,
        res: {} as never,
      });
    const OWNER = 1;
    const BANNED = 2;
    const VISITOR = 3;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);

    beforeAll(async () => {
      fixture = await startSafetyPostgres([
        ...SAFETY_FIXTURE_MIGRATIONS,
        "operations/migrations/0047_circles_bans_and_shares.sql",
      ]);
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      await q(
        'truncate circles_app.users, circles_app.streams, circles_app."liveViewers" restart identity cascade',
      );
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,3) i`,
      );
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,3) i`,
      );
      for (const id of [OWNER, BANNED, VISITOR]) {
        await confirmAge(id, dobYearsAgo(30));
      }
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (70,${OWNER},'Open','x','Art','public','adult')`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values (70,${OWNER},'owner'),(70,${BANNED},'member')`,
      );
      await q(
        `insert into circles_app.posts (id,"authorId","circleId",text) values (500,${OWNER},70,'owner post')`,
      );
      await q(
        `insert into circles_app.comments (id,"postId","authorId",text) values (600,500,${BANNED},'before removal')`,
      );
      await social(OWNER).removeMember({ circleId: 70, userId: BANNED });
    }, 60_000);

    it("refuses a comment, a reaction and a share from the removed person", async () => {
      await expect(
        social(BANNED).comment({ postId: 500, text: "still here" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        social(BANNED).likePost({ postId: 500, liked: true }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        social(BANNED).sharePost({ postId: 500 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const { rows } = await q(
        `select (select count(*) from circles_app.comments where "authorId"=$1)::int as comments,
                (select count(*) from circles_app.reactions where "userId"=$1)::int as reactions`,
        [BANNED],
      );
      expect(rows[0]).toEqual({ comments: 1, reactions: 0 });
    });

    it("still lets the removed person clean up and report, and leaves visitors alone", async () => {
      await expect(
        social(BANNED).deleteComment({ commentId: 600 }),
      ).resolves.toEqual({ success: true });
      await expect(
        social(BANNED).likePost({ postId: 500, liked: false }),
      ).resolves.toMatchObject({ liked: false });
      await expect(
        social(VISITOR).comment({ postId: 500, text: "hello" }),
      ).resolves.toMatchObject({ text: "hello" });
      await expect(
        social(VISITOR).likePost({ postId: 500, liked: true }),
      ).resolves.toMatchObject({ liked: true });
    });

    it("lets the person participate again once the ban is lifted", async () => {
      await social(OWNER).unbanMember({ circleId: 70, userId: BANNED });
      await expect(
        social(BANNED).comment({ postId: 500, text: "back" }),
      ).resolves.toMatchObject({ text: "back" });
    });

    it("keeps the removed person out of the circle's live: no chat, no reactions", async () => {
      const { rows } = await q(
        `insert into circles_app.streams ("hostId","circleId",title,status,"lastHeartbeatAt","readyAt")
         values ($1,70,'live','live',now(),now()) returning id`,
        [OWNER],
      );
      const streamId = rows[0].id as number;
      // Even a viewer row left over from before the removal must not keep chat open.
      await q(
        `insert into circles_app."liveViewers" ("streamId","userId","lastSeenAt",generation)
         values ($1,$2,now(),1)`,
        [streamId, BANNED],
      );
      const live = liveRouter.createCaller({
        user: { id: BANNED } as never,
        req: {} as never,
        res: {} as never,
      });
      await expect(
        live.sendChat({ streamId, text: "still here" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(live.react({ streamId })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const chat = await q(
        `select count(*)::int as n from circles_app."liveChat"`,
      );
      expect(chat.rows[0].n).toBe(0);
    });
  },
);
