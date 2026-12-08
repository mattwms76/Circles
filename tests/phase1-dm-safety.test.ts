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
const realtime = vi.hoisted(() => ({ publish: vi.fn() }));
vi.mock("../server/realtime-bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/realtime-bus")>()),
  publishRealtime: realtime.publish,
}));

const { confirmAge } = await import("../server/age-service");
const { socialRouter } = await import("../server/social-router");
const {
  MESSAGE_REQUESTS_PER_DAY,
  MESSAGE_REQUEST_SENT_MESSAGE,
  recordMessageRequest,
} = await import("../server/dm-safety-service");

function dobYearsAgo(years: number, now = new Date()): string {
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

const publicNameCases = [
  {
    profile: "public pseudonym",
    name: "  Lunar Otter  ",
    expected: "Lunar Otter",
  },
  { profile: "empty name", name: "", expected: "Circles member" },
  { profile: "blank name", name: " \t ", expected: "Circles member" },
  { profile: "missing profile", name: null, expected: "Circles member" },
];

describe.skipIf(!hasSafetyPostgres)(
  "Blocking and message requests against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const caller = (id: number) =>
      socialRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });
    const TEEN_A = 1;
    const TEEN_B = 2;
    const ADULT_A = 3;
    const ADULT_B = 4;
    const ADULT_C = 5;
    const EXTRA_ADULTS_FROM = 10;
    const USERS = EXTRA_ADULTS_FROM + MESSAGE_REQUESTS_PER_DAY + 1;

    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);

    async function mutualFollow(a: number, b: number) {
      await q(
        `insert into circles_app.follows ("followerId","followingId") values ($1,$2),($2,$1)`,
        [a, b],
      );
    }

    beforeAll(async () => {
      fixture = await startSafetyPostgres("approved-products-without-old-hold");
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      realtime.publish.mockClear();
      await q("truncate circles_app.users restart identity cascade");
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Private sign-in name '||i from generate_series(1,${USERS}) i`,
      );
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,${USERS}) i`,
      );
      await confirmAge(TEEN_A, dobYearsAgo(16));
      await confirmAge(TEEN_B, dobYearsAgo(17));
      for (const adult of [ADULT_A, ADULT_B, ADULT_C]) {
        await confirmAge(adult, dobYearsAgo(30));
      }
    }, 60_000);

    it("hides two people from each other everywhere once either blocks", async () => {
      await mutualFollow(ADULT_A, ADULT_B);
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (200,${ADULT_B},'from B'),(201,${ADULT_C},'from C')`,
      );
      await q(
        `insert into circles_app.comments ("postId","authorId",text) values (201,${ADULT_B},'B on C'),(201,${ADULT_A},'A on C')`,
      );
      const thread = await caller(ADULT_A).openDirect({ userId: ADULT_B });
      await caller(ADULT_B).sendMessage({
        conversationId: thread.id,
        text: "hi",
      });

      await expect(caller(ADULT_A).block({ userId: ADULT_B })).resolves.toEqual(
        {
          blocked: true,
        },
      );
      // Idempotent.
      await expect(caller(ADULT_A).block({ userId: ADULT_B })).resolves.toEqual(
        {
          blocked: true,
        },
      );

      for (const [viewer, other] of [
        [ADULT_A, ADULT_B],
        [ADULT_B, ADULT_A],
      ] as const) {
        await expect(caller(viewer).profile({ id: other })).resolves.toBeNull();
        const people = await caller(viewer).profilesPage({});
        expect(people.items.map((p) => p.id)).not.toContain(other);
        const feed = await caller(viewer).feedPage({ filter: "for-you" });
        expect(feed.items.map((p) => p.author.id)).not.toContain(other);
        const comments = (await caller(viewer).commentsPage({ postId: 201 }))
          .items;
        expect(comments.map((c) => c.author.id)).not.toContain(other);
        const inbox = await caller(viewer).conversationsPage({});
        expect(inbox.items.map((c) => c.id)).not.toContain(thread.id);
        await expect(
          caller(viewer).messages({ conversationId: thread.id }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(
          caller(viewer).sendMessage({ conversationId: thread.id, text: "x" }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(
          caller(viewer).openDirect({ userId: other }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(
          caller(viewer).follow({ userId: other }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
      }
      // Follows were removed both ways.
      const follows = await q(
        `select count(*)::int as n from circles_app.follows where ("followerId"=$1 and "followingId"=$2) or ("followerId"=$2 and "followingId"=$1)`,
        [ADULT_A, ADULT_B],
      );
      expect(follows.rows[0].n).toBe(0);
      // Only the blocker sees the block, and the blocked person can block back.
      expect(
        (await caller(ADULT_A).blockedUsers()).map((b) => b.userId),
      ).toEqual([ADULT_B]);
      expect(await caller(ADULT_B).blockedUsers()).toEqual([]);
      await expect(caller(ADULT_B).block({ userId: ADULT_A })).resolves.toEqual(
        {
          blocked: true,
        },
      );
      // Other people are unaffected.
      await expect(
        caller(ADULT_C).profile({ id: ADULT_B }),
      ).resolves.not.toBeNull();
    });

    it.each(publicNameCases)(
      "lists a blocked user with $profile without exposing their private sign-in name",
      async ({ name, expected }) => {
        await caller(ADULT_A).block({ userId: ADULT_B });
        if (name === null) {
          await q(`delete from circles_app.profiles where "userId"=$1`, [
            ADULT_B,
          ]);
        } else {
          await q(`update circles_app.profiles set name=$1 where "userId"=$2`, [
            name,
            ADULT_B,
          ]);
        }

        await expect(caller(ADULT_A).blockedUsers()).resolves.toEqual([
          {
            userId: ADULT_B,
            name: expected,
            blockedAt: expect.any(String),
          },
        ]);
        expect(await caller(ADULT_B).blockedUsers()).toEqual([]);
      },
    );

    it("restores visibility on unblock but not the old follows", async () => {
      await mutualFollow(ADULT_A, ADULT_B);
      await caller(ADULT_A).block({ userId: ADULT_B });
      await caller(ADULT_A).unblock({ userId: ADULT_B });
      await expect(
        caller(ADULT_A).profile({ id: ADULT_B }),
      ).resolves.not.toBeNull();
      const follows = await q(
        `select count(*)::int as n from circles_app.follows`,
      );
      expect(follows.rows[0].n).toBe(0);
    });

    it("refuses self-blocks and cross-space blocks without revealing the account", async () => {
      await expect(
        caller(ADULT_A).block({ userId: ADULT_A }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(
        caller(ADULT_A).block({ userId: TEEN_A }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });

    it("nudges the recipient's realtime stream once when a new request arrives", async () => {
      await expect(
        caller(ADULT_A).openDirect({ userId: ADULT_B }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      // A content-free activity hint; the Message Requests screen refetches on it.
      expect(realtime.publish).toHaveBeenCalledTimes(1);
      expect(realtime.publish).toHaveBeenCalledWith(ADULT_B, {
        type: "activity",
      });

      // Asking again changes nothing, so nobody is nudged again.
      await expect(
        caller(ADULT_A).openDirect({ userId: ADULT_B }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(realtime.publish).toHaveBeenCalledTimes(1);
    });

    it("does not nudge a recipient who has muted the sender", async () => {
      await q(
        `insert into circles_app."userMutes" ("muterId","mutedId") values ($1,$2)`,
        [ADULT_B, ADULT_A],
      );
      await expect(
        caller(ADULT_A).openDirect({ userId: ADULT_B }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(realtime.publish).not.toHaveBeenCalled();
    });

    it("needs the recipient to accept a request before first contact", async () => {
      await expect(
        caller(ADULT_A).openDirect({ userId: ADULT_B }),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: MESSAGE_REQUEST_SENT_MESSAGE,
      });
      // Asking again does not create a second request.
      await expect(
        caller(ADULT_A).openDirect({ userId: ADULT_B }),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const requests = await caller(ADULT_B).messageRequests();
      expect(requests).toHaveLength(1);
      expect(requests[0]?.from.id).toBe(ADULT_A);
      expect(await caller(ADULT_A).messageRequests()).toEqual([]);
      // Nobody else can answer it, and no conversation exists yet.
      await expect(
        caller(ADULT_C).respondMessageRequest({
          requestId: requests[0]!.id,
          accept: true,
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      const before = await q(
        `select count(*)::int as n from circles_app.conversations`,
      );
      expect(before.rows[0].n).toBe(0);

      const accepted = await caller(ADULT_B).respondMessageRequest({
        requestId: requests[0]!.id,
        accept: true,
      });
      expect(accepted.status).toBe("accepted");
      const opened = await caller(ADULT_A).openDirect({ userId: ADULT_B });
      expect(opened.id).toBe(accepted.conversationId);
      await expect(
        caller(ADULT_A).sendMessage({
          conversationId: opened.id,
          text: "thanks",
        }),
      ).resolves.toMatchObject({ text: "thanks" });
      expect(await caller(ADULT_B).messageRequests()).toEqual([]);
    });

    it.each(publicNameCases)(
      "lists an incoming request with $profile without exposing the sender's private sign-in name",
      async ({ name, expected }) => {
        await expect(
          caller(ADULT_B).openDirect({ userId: ADULT_A }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        if (name === null) {
          await q(`delete from circles_app.profiles where "userId"=$1`, [
            ADULT_B,
          ]);
        } else {
          await q(`update circles_app.profiles set name=$1 where "userId"=$2`, [
            name,
            ADULT_B,
          ]);
        }

        await expect(caller(ADULT_A).messageRequests()).resolves.toEqual([
          {
            id: expect.any(Number),
            from: {
              id: ADULT_B,
              name: expected,
              handle: name === null ? "" : `person${ADULT_B}`,
              avatar: "",
            },
            createdAt: expect.any(String),
          },
        ]);
        expect(await caller(ADULT_B).messageRequests()).toEqual([]);
      },
    );

    it("keeps a declined request closed without telling the sender", async () => {
      await caller(ADULT_A)
        .openDirect({ userId: ADULT_B })
        .catch(() => undefined);
      const [request] = await caller(ADULT_B).messageRequests();
      await expect(
        caller(ADULT_B).respondMessageRequest({
          requestId: request!.id,
          accept: false,
        }),
      ).resolves.toEqual({ status: "declined" });
      // A closed request cannot be answered again: a declined (or otherwise closed) row must
      // never be turned into consent after the fact.
      await expect(
        caller(ADULT_B).respondMessageRequest({
          requestId: request!.id,
          accept: true,
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(ADULT_A).openDirect({ userId: ADULT_B }),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: MESSAGE_REQUEST_SENT_MESSAGE,
      });
      expect(await caller(ADULT_B).messageRequests()).toEqual([]);
    });

    it("lets mutual followers message straight away", async () => {
      await mutualFollow(TEEN_A, TEEN_B);
      const thread = await caller(TEEN_A).openDirect({ userId: TEEN_B });
      await expect(
        caller(TEEN_A).sendMessage({ conversationId: thread.id, text: "hey" }),
      ).resolves.toMatchObject({ text: "hey" });
    });

    it("refuses one-sided messages in legacy threads until the other person replies", async () => {
      await q(`
        insert into circles_app.conversations (id,kind,"directKey") values (60,'direct','${ADULT_A}:${ADULT_C}');
        insert into circles_app."conversationParticipants" ("conversationId","userId") values (60,${ADULT_A}),(60,${ADULT_C});
        insert into circles_app.messages ("conversationId","authorId",text) values (60,${ADULT_A},'unanswered');
      `);
      await expect(
        caller(ADULT_A).sendMessage({ conversationId: 60, text: "again" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      // The recipient can always reply, which opens the thread both ways.
      await caller(ADULT_C).sendMessage({ conversationId: 60, text: "hello" });
      await expect(
        caller(ADULT_A).sendMessage({ conversationId: 60, text: "again" }),
      ).resolves.toMatchObject({ text: "again" });
    });

    it("never sends requests across spaces", async () => {
      await expect(
        caller(ADULT_A).openDirect({ userId: TEEN_A }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      const rows = await q(
        `select count(*)::int as n from circles_app."directMessageRequests"`,
      );
      expect(rows.rows[0].n).toBe(0);
    });

    it("closes pending requests when either person blocks", async () => {
      await caller(ADULT_A)
        .openDirect({ userId: ADULT_B })
        .catch(() => undefined);
      await caller(ADULT_B).block({ userId: ADULT_A });
      expect(await caller(ADULT_B).messageRequests()).toEqual([]);
      const rows = await q(
        `select status from circles_app."directMessageRequests" where "senderId"=$1`,
        [ADULT_A],
      );
      expect(rows.rows[0].status).toBe("declined");
    });

    it("turns accepted requests into declined in both directions when either person blocks", async () => {
      await caller(ADULT_A)
        .openDirect({ userId: ADULT_B })
        .catch(() => undefined);
      const [request] = await caller(ADULT_B).messageRequests();
      await caller(ADULT_B).respondMessageRequest({
        requestId: request!.id,
        accept: true,
      });
      // The blocker here is the one who sent the accepted request.
      await caller(ADULT_A).block({ userId: ADULT_B });
      await caller(ADULT_A).unblock({ userId: ADULT_B });
      // Only the real request stays, declined. Blocking no longer writes a marker row into
      // message requests: the blocked person never sent one.
      const rows = await q(
        `select "senderId",status from circles_app."directMessageRequests" order by "senderId"`,
      );
      expect(rows.rows).toEqual([{ senderId: ADULT_A, status: "declined" }]);
      await expect(
        caller(ADULT_B).openDirect({ userId: ADULT_A }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("cannot answer a closed request left behind by an old block marker", async () => {
      // Simulates a row written by the pre-fix code: a declined request in B's name that B never
      // sent, known to A through their data export.
      const marker = await q(
        `insert into circles_app."directMessageRequests" ("senderId","recipientId",status,"respondedAt")
         values ($1,$2,'declined',now()) returning id`,
        [ADULT_B, ADULT_A],
      );
      await expect(
        caller(ADULT_A).respondMessageRequest({
          requestId: marker.rows[0].id,
          accept: true,
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(ADULT_A).openDirect({ userId: ADULT_B }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("does not let other people's blocks use up the blocked person's request quota", async () => {
      await confirmAge(EXTRA_ADULTS_FROM, dobYearsAgo(25));
      // Three people block ADULT_A; before the fix each block wrote a request row attributed
      // to ADULT_A and counted against ADULT_A's daily quota.
      for (const blocker of [ADULT_B, ADULT_C, EXTRA_ADULTS_FROM]) {
        await caller(blocker).block({ userId: ADULT_A });
      }
      const rows = await q(
        `select count(*)::int as n from circles_app."directMessageRequests" where "senderId"=$1`,
        [ADULT_A],
      );
      expect(rows.rows[0].n).toBe(0);
      // ADULT_A can still spend their full daily quota (each openDirect rejects FORBIDDEN while
      // the request stays pending; a spent-up quota would fail with TOO_MANY_REQUESTS instead).
      for (let i = 1; i <= MESSAGE_REQUESTS_PER_DAY; i += 1) {
        const target = EXTRA_ADULTS_FROM + i;
        await confirmAge(target, dobYearsAgo(25));
        await expect(
          caller(ADULT_A).openDirect({ userId: target }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      const sent = await q(
        `select count(*)::int as n from circles_app."directMessageRequests" where "senderId"=$1`,
        [ADULT_A],
      );
      expect(sent.rows[0].n).toBe(MESSAGE_REQUESTS_PER_DAY);
    }, 60_000);

    it("forgets 'they replied before' once either person blocks, even after an unblock", async () => {
      await q(`
        insert into circles_app.conversations (id,kind,"directKey") values (61,'direct','${ADULT_A}:${ADULT_C}');
        insert into circles_app."conversationParticipants" ("conversationId","userId") values (61,${ADULT_A}),(61,${ADULT_C});
        insert into circles_app.messages ("conversationId","authorId",text,"createdAt") values
          (61,${ADULT_A},'hi',now()-interval '2 days'),(61,${ADULT_C},'hello',now()-interval '1 day');
      `);
      await expect(
        caller(ADULT_A).sendMessage({ conversationId: 61, text: "before" }),
      ).resolves.toMatchObject({ text: "before" });
      await caller(ADULT_C).block({ userId: ADULT_A });
      await caller(ADULT_C).unblock({ userId: ADULT_A });
      await expect(
        caller(ADULT_A).sendMessage({ conversationId: 61, text: "after" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      // The old messages count for neither side; they need a request or mutual follows again.
      await expect(
        caller(ADULT_C).sendMessage({ conversationId: 61, text: "mine" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it(`limits new message requests to ${MESSAGE_REQUESTS_PER_DAY} a day`, async () => {
      for (let i = 0; i <= MESSAGE_REQUESTS_PER_DAY; i += 1) {
        await confirmAge(EXTRA_ADULTS_FROM + i, dobYearsAgo(25));
      }
      for (let i = 0; i < MESSAGE_REQUESTS_PER_DAY; i += 1) {
        await expect(
          caller(ADULT_A).openDirect({ userId: EXTRA_ADULTS_FROM + i }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      await expect(
        caller(ADULT_A).openDirect({
          userId: EXTRA_ADULTS_FROM + MESSAGE_REQUESTS_PER_DAY,
        }),
      ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    }, 60_000);

    it("serializes concurrent first-contact requests against the sender's final daily slot", async () => {
      const alreadyUsed = Array.from(
        { length: MESSAGE_REQUESTS_PER_DAY - 1 },
        (_, index) => EXTRA_ADULTS_FROM + index,
      );
      await q(
        `insert into circles_app."directMessageRequests" ("senderId","recipientId") select $1, recipient from unnest($2::integer[]) as candidates(recipient)`,
        [ADULT_A, alreadyUsed],
      );
      const remainingRecipients = [
        EXTRA_ADULTS_FROM + MESSAGE_REQUESTS_PER_DAY - 1,
        EXTRA_ADULTS_FROM + MESSAGE_REQUESTS_PER_DAY,
      ];

      const attempts = await Promise.allSettled(
        remainingRecipients.map((recipient) =>
          recordMessageRequest(ADULT_A, recipient),
        ),
      );
      expect(
        attempts.filter((attempt) => attempt.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        attempts.filter((attempt) => attempt.status === "rejected"),
      ).toHaveLength(1);
      const rejected = attempts.find(
        (attempt): attempt is PromiseRejectedResult =>
          attempt.status === "rejected",
      );
      expect(rejected?.reason).toMatchObject({ code: "TOO_MANY_REQUESTS" });

      const rows = await q(
        `select count(*)::int as total from circles_app."directMessageRequests" where "senderId" = $1`,
        [ADULT_A],
      );
      expect(rows.rows[0].total).toBe(MESSAGE_REQUESTS_PER_DAY);
    }, 60_000);
  },
);
