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
const pushes = vi.hoisted(() => ({ sent: [] as number[] }));
vi.mock("../server/push-notifications", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notifyUserPush: async (userId: number) => {
    pushes.sent.push(userId);
  },
}));

const { confirmAge } = await import("../server/age-service");
const { socialRouter } = await import("../server/social-router");
const { MESSAGES_PER_MINUTE, filterNotifiableRecipients } =
  await import("../server/dm-safety-service");
const { subscribeRealtime } = await import("../server/realtime-bus");

function dobYearsAgo(years: number, now = new Date()): string {
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "Mute and per-user message rate limit against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const caller = (id: number) =>
      socialRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });
    const A = 1;
    const B = 2;
    const C = 3;
    const TEEN = 4;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);

    beforeAll(async () => {
      fixture = await startSafetyPostgres("approved-products-without-old-hold");
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      await q("truncate circles_app.users restart identity cascade");
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Private sign-in name '||i from generate_series(1,4) i`,
      );
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,4) i`,
      );
      for (const adult of [A, B, C]) await confirmAge(adult, dobYearsAgo(30));
      await confirmAge(TEEN, dobYearsAgo(16));
      // A and B follow each other, so they may DM.
      await q(
        `insert into circles_app.follows ("followerId","followingId") values (1,2),(2,1)`,
      );
    }, 60_000);

    it("mute hides the person from the muter's feed and comments only, silently", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (300,${B},'from B'),(301,${C},'from C')`,
      );
      await q(
        `insert into circles_app.comments ("postId","authorId",text) values (301,${B},'B on C'),(301,${C},'C on C')`,
      );
      await expect(caller(A).mute({ userId: B })).resolves.toEqual({
        muted: true,
      });
      await expect(caller(A).mute({ userId: B })).resolves.toEqual({
        muted: true,
      });
      const feed = await caller(A).feedPage({ filter: "for-you" });
      expect(feed.items.map((p) => p.author.id)).not.toContain(B);
      expect(feed.items.map((p) => p.author.id)).toContain(C);
      const comments = (await caller(A).commentsPage({ postId: 301 })).items;
      expect(comments.map((c) => c.author.id)).toEqual([C]);
      // B is not told and still sees A; the mute is one-way.
      const bFeed = await caller(B).feedPage({ filter: "for-you" });
      expect(bFeed.items.map((p) => p.author.id)).toContain(C);
      await expect(caller(B).profile({ id: A })).resolves.not.toBeNull();
      expect(await caller(B).mutedUsers()).toEqual([]);
      // The muted person's own profile posts stay reachable.
      const own = await caller(A).feedPage({ filter: "for-you", authorId: B });
      expect(own.items.map((p) => p.author.id)).toContain(B);
      expect((await caller(A).mutedUsers()).map((m) => m.userId)).toEqual([B]);
      await caller(A).unmute({ userId: B });
      expect(await caller(A).mutedUsers()).toEqual([]);
      const after = await caller(A).feedPage({ filter: "for-you" });
      expect(after.items.map((p) => p.author.id)).toContain(B);
    });

    it.each([
      {
        profile: "public pseudonym",
        name: "  Lunar Otter  ",
        expected: "Lunar Otter",
      },
      { profile: "empty name", name: "", expected: "Circles member" },
      { profile: "blank name", name: " \t ", expected: "Circles member" },
      { profile: "missing profile", name: null, expected: "Circles member" },
    ])(
      "lists a muted user with $profile without exposing their private sign-in name",
      async ({ name, expected }) => {
        await caller(A).mute({ userId: B });
        if (name === null) {
          await q(`delete from circles_app.profiles where "userId"=$1`, [B]);
        } else {
          await q(`update circles_app.profiles set name=$1 where "userId"=$2`, [
            name,
            B,
          ]);
        }

        await expect(caller(A).mutedUsers()).resolves.toEqual([
          { userId: B, name: expected, mutedAt: expect.any(String) },
        ]);
        expect(await caller(B).mutedUsers()).toEqual([]);
      },
    );

    it("sends no comment activity, push or realtime ping to someone who muted the commenter", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (310,${A},'from A')`,
      );
      const realtime: number[] = [];
      const stop = subscribeRealtime(A, () => realtime.push(A));
      try {
        pushes.sent.length = 0;
        await caller(A).mute({ userId: B });
        await caller(B).comment({ postId: 310, text: "muted comment" });
        expect(pushes.sent).toEqual([]);
        expect(realtime).toEqual([]);
        const muted = await q(
          `select count(*)::int n from circles_app."activityItems" where "recipientId"=${A}`,
        );
        expect(muted.rows[0].n).toBe(0);

        await caller(A).unmute({ userId: B });
        await caller(B).comment({ postId: 310, text: "heard comment" });
        expect(pushes.sent).toEqual([A]);
        expect(realtime).toEqual([A]);
        // Commenting on your own post never pings you.
        await caller(A).comment({ postId: 310, text: "my own" });
        expect(pushes.sent).toEqual([A]);
        expect(realtime).toEqual([A]);
      } finally {
        stop();
      }
    });

    it("decides who may be notified for every recipient in one query", async () => {
      await q(`delete from circles_app."userMutes"`);
      await q(`delete from circles_app."userBlocks"`);
      // C mutes A, B blocks nobody; TEEN is in the other space.
      await q(
        `insert into circles_app."userMutes" ("muterId","mutedId") values (${C},${A})`,
      );
      // Count the statements the helper starts on the database handle.
      let statements = 0;
      const counted = new Proxy(fixture.db, {
        get(target, property, receiver) {
          if (property === "execute" || property === "select") statements += 1;
          return Reflect.get(target, property, receiver);
        },
      });
      const notifiable = await filterNotifiableRecipients(counted as never, A, [
        B,
        C,
        TEEN,
      ]);
      expect(notifiable).toEqual([B]);
      // One select for mutes plus one batched visibility query, however many recipients.
      expect(statements).toBe(2);
      await q(`delete from circles_app."userMutes"`);
    });

    it("cannot mute yourself or someone in the other age space", async () => {
      await expect(caller(A).mute({ userId: A })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(caller(A).mute({ userId: TEEN })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });

    it("limits how many messages one person can send per minute", async () => {
      const thread = await caller(A).openDirect({ userId: B });
      for (let i = 0; i < MESSAGES_PER_MINUTE; i += 1) {
        await caller(A).sendMessage({
          conversationId: thread.id,
          text: `m${i}`,
        });
      }
      await expect(
        caller(A).sendMessage({
          conversationId: thread.id,
          text: "one too many",
        }),
      ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
      // The limit is per sender: the other person can still reply.
      await expect(
        caller(B).sendMessage({ conversationId: thread.id, text: "reply" }),
      ).resolves.toMatchObject({ text: "reply" });
    });

    it("holds the per-minute limit when many messages are sent at once", async () => {
      // Eight separate threads, so per-conversation locking cannot hide a race.
      const others = [5, 6, 7, 8, 9, 10, 11, 12];
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(5,12) i`,
      );
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(5,12) i`,
      );
      const threads: number[] = [];
      for (const other of others) {
        await confirmAge(other, dobYearsAgo(30));
        await q(
          `insert into circles_app.follows ("followerId","followingId") values (${A},${other}),(${other},${A})`,
        );
        threads.push((await caller(A).openDirect({ userId: other })).id);
      }
      // Start just under the limit so a race would push the total past it.
      await q(
        `insert into circles_app.messages ("conversationId","authorId",text) select ${threads[0]}, ${A}, 'seed ' || g from generate_series(1, ${MESSAGES_PER_MINUTE - 3}) g`,
      );
      const results = await Promise.allSettled(
        threads.map((conversationId, i) =>
          caller(A).sendMessage({ conversationId, text: `burst ${i}` }),
        ),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
      const stored = await q(
        `select count(*)::int n from circles_app.messages where "authorId"=${A}`,
      );
      expect(stored.rows[0].n).toBe(MESSAGES_PER_MINUTE);
    });
  },
);
