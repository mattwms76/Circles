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
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { confirmAge } = await import("../server/age-service");
const { socialRouter } = await import("../server/social-router");
const { safetyRouter } = await import("../server/safety-router");
const { onboardingRouter } = await import("../server/onboarding-router");
const { liveRouter } = await import("../server/live-router");
const { softDeleteContent, restoreCircleModerationRemoval } =
  await import("../server/content-removal");

function dobYearsAgo(years: number, now = new Date()): string {
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe("platform safety wiring (static)", () => {
  it("mounts the safety router and keeps admin actions behind adminProcedure", () => {
    expect(readFileSync("server/routers.ts", "utf8")).toContain(
      "safety: safetyRouter",
    );
    const source = readFileSync("server/safety-router.ts", "utf8");
    for (const name of [
      "adminQueue",
      "adminResolve",
      "adminTakedown",
      "adminRestore",
      "adminSuspend",
      "adminUnsuspend",
    ]) {
      expect(source).toMatch(new RegExp(`${name}: adminProcedure`));
    }
    expect(source).toMatch(/report: spaceProcedure/);
  });
});

describe.skipIf(!hasSafetyPostgres)(
  "Platform reporting, takedowns and suspensions against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const ctx = (id: number, role: "user" | "admin" = "user") => ({
      user: { id, role } as never,
      req: {} as never,
      res: {} as never,
    });
    const social = (id: number) => socialRouter.createCaller(ctx(id));
    const safety = (id: number) => safetyRouter.createCaller(ctx(id));
    const admin = (id: number) => safetyRouter.createCaller(ctx(id, "admin"));
    const live = (id: number) => liveRouter.createCaller(ctx(id));
    const onboarding = (id: number) => onboardingRouter.createCaller(ctx(id));

    const ADULT_A = 1;
    const ADULT_B = 2;
    const ADULT_C = 3;
    const TEEN_A = 4;
    const ADMIN = 9;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);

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
      await q(
        "truncate circles_app.users, circles_app.streams restart identity cascade",
      );
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,9) i`,
      );
      await q(`update circles_app.users set role='admin' where id=${ADMIN}`);
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,9) i`,
      );
      for (const adult of [ADULT_A, ADULT_B, ADULT_C, ADMIN]) {
        await confirmAge(adult, dobYearsAgo(30));
      }
      await confirmAge(TEEN_A, dobYearsAgo(16));
    }, 60_000);

    async function queue(status?: "open" | "actioned" | "dismissed") {
      return (await admin(ADMIN).adminQueue(status ? { status } : undefined))
        .items;
    }

    it("refuses every admin action to ordinary members", async () => {
      await expect(safety(ADULT_A).adminQueue()).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        safety(ADULT_A).adminResolve({ reportId: 1, action: "dismiss" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        safety(ADULT_A).adminSuspend({ userId: ADULT_B, reason: "nope" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        safety(ADULT_A).adminTakedown({
          targetType: "post",
          targetId: 1,
          reason: "nope",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("only accepts a reason from the fixed list members are shown", async () => {
      await expect(
        safety(ADULT_A).report({
          targetType: "post",
          targetId: 300,
          reason: "anything I like to type" as never,
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });

    it("puts reports on global posts, comments, DMs, people and live streams into the admin queue", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (300,${ADULT_B},'global post')`,
      );
      await q(
        `insert into circles_app.comments (id,"postId","authorId",text) values (400,300,${ADULT_C},'nasty comment')`,
      );
      await q(
        `insert into circles_app.follows ("followerId","followingId") values (${ADULT_A},${ADULT_B}),(${ADULT_B},${ADULT_A})`,
      );
      const thread = await social(ADULT_A).openDirect({ userId: ADULT_B });
      const dm = await social(ADULT_B).sendMessage({
        conversationId: thread.id,
        text: "bad dm",
      });
      await q(
        `insert into circles_app.streams (id,"hostId",title,status,"lastHeartbeatAt","readyAt") values (500,${ADULT_C},'bad live','live',now(),now())`,
      );

      // The existing post report button now works for global posts.
      await social(ADULT_A).report({ postId: 300, reason: "spam" });
      await safety(ADULT_A).report({
        targetType: "comment",
        targetId: 400,
        reason: "Something else",
      });
      await safety(ADULT_A).report({
        targetType: "message",
        targetId: dm.id,
        reason: "Something else",
      });
      await safety(ADULT_A).report({
        targetType: "user",
        targetId: ADULT_C,
        reason: "Something else",
      });
      await safety(ADULT_A).report({
        targetType: "live_stream",
        targetId: 500,
        reason: "Something else",
      });
      // Re-reporting updates the same row.
      await safety(ADULT_A).report({
        targetType: "post",
        targetId: 300,
        reason: "Spam or scam",
      });

      const items = await queue();
      expect(
        items
          .map((i) => `${i.targetType}:${i.targetId}:${i.subjectUserId}`)
          .sort(),
      ).toEqual(
        [
          `comment:400:${ADULT_C}`,
          `live_stream:500:${ADULT_C}`,
          `message:${dm.id}:${ADULT_B}`,
          `post:300:${ADULT_B}`,
          `user:${ADULT_C}:${ADULT_C}`,
        ].sort(),
      );
      expect(items.find((i) => i.targetType === "post")?.reason).toBe(
        "Spam or scam",
      );
      expect(items.find((i) => i.targetType === "message")?.preview).toBe(
        "bad dm",
      );
    });

    it("refuses reports about things the reporter cannot see", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (301,${TEEN_A},'teen post')`,
      );
      await expect(
        safety(ADULT_A).report({
          targetType: "post",
          targetId: 301,
          reason: "Something else",
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        safety(ADULT_A).report({
          targetType: "user",
          targetId: TEEN_A,
          reason: "Something else",
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        safety(ADULT_A).report({
          targetType: "user",
          targetId: ADULT_A,
          reason: "Something else",
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await q(`
        insert into circles_app.conversations (id,kind,"directKey") values (70,'direct','${ADULT_B}:${ADULT_C}');
        insert into circles_app."conversationParticipants" ("conversationId","userId") values (70,${ADULT_B}),(70,${ADULT_C});
        insert into circles_app.messages (id,"conversationId","authorId",text) values (700,70,${ADULT_B},'private');
      `);
      await expect(
        safety(ADULT_A).report({
          targetType: "message",
          targetId: 700,
          reason: "Something else",
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("still lets people report someone after blocking them", async () => {
      await q(`
        insert into circles_app.conversations (id,kind,"directKey") values (71,'direct','${ADULT_A}:${ADULT_B}');
        insert into circles_app."conversationParticipants" ("conversationId","userId") values (71,${ADULT_A}),(71,${ADULT_B});
        insert into circles_app.messages (id,"conversationId","authorId",text) values (710,71,${ADULT_B},'threat');
      `);
      await social(ADULT_A).block({ userId: ADULT_B });
      await safety(ADULT_A).report({
        targetType: "user",
        targetId: ADULT_B,
        reason: "Something else",
      });
      await safety(ADULT_A).report({
        targetType: "message",
        targetId: 710,
        reason: "Something else",
      });
      expect((await queue()).map((i) => i.targetType).sort()).toEqual([
        "message",
        "user",
      ]);
    });

    it("takes reported content down for everyone, author included, and can restore it", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (310,${ADULT_B},'take me down'),(311,${ADULT_B},'fine')`,
      );
      await social(ADULT_A).report({ postId: 310, reason: "hate" });
      await social(ADULT_C).report({ postId: 310, reason: "hate speech" });
      const [first] = await queue();
      expect(first?.openReportsOnTarget).toBe(2);
      await expect(
        admin(ADMIN).adminResolve({
          reportId: first!.id,
          action: "takedown",
          note: "hate",
        }),
      ).resolves.toEqual({ status: "actioned" });
      expect(await queue()).toEqual([]);
      expect((await queue("actioned")).length).toBe(2);

      for (const viewer of [ADULT_A, ADULT_B, ADULT_C]) {
        const feed = await social(viewer).feedPage({ filter: "for-you" });
        expect(feed.items.map((p) => p.id)).toEqual([311]);
        await expect(
          social(viewer).commentsPage({ postId: 310 }),
        ).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
      }
      await expect(
        social(ADULT_A).likePost({ postId: 310 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      // The row is kept as evidence.
      expect(
        (await q(`select count(*)::int n from circles_app.posts where id=310`))
          .rows[0].n,
      ).toBe(1);

      await admin(ADMIN).adminRestore({
        targetType: "post",
        targetId: 310,
        note: "appeal upheld",
      });
      const feed = await social(ADULT_A).feedPage({ filter: "for-you" });
      expect(feed.items.map((p) => p.id).sort()).toEqual([310, 311]);
      const audit = await q(
        `select action from circles_app."safetyAdminActions" order by id`,
      );
      expect(audit.rows.map((r) => r.action)).toEqual(["takedown", "restore"]);
    });

    it("records an admin takedown over a circle removal, so lifting the circle removal keeps it down", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (320,${ADULT_B},'circle removed')`,
      );
      await softDeleteContent(fixture.db as never, {
        targetType: "post",
        targetId: 320,
        removedBy: ADULT_C,
        reason: "circle_moderation",
      });
      await admin(ADMIN).adminTakedown({
        targetType: "post",
        targetId: 320,
        reason: "hate",
      });
      const row = await q(
        `select source,reason,"takenDownBy" from circles_app."contentTakedowns" where "targetId"=320`,
      );
      expect(row.rows).toEqual([
        { source: "admin", reason: "hate", takenDownBy: ADMIN },
      ]);
      // An overturned circle appeal only lifts circle removals.
      await restoreCircleModerationRemoval(fixture.db as never, 320);
      const feed = await social(ADULT_A).feedPage({ filter: "for-you" });
      expect(feed.items.map((p) => p.id)).not.toContain(320);
    });

    it("never lets an admin restore bring back something its author deleted", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (321,${ADULT_B},'author deleted')`,
      );
      await softDeleteContent(fixture.db as never, {
        targetType: "post",
        targetId: 321,
        removedBy: ADULT_B,
        reason: "author_deleted",
      });
      const before = await q(
        `select * from circles_app."contentTakedowns" where "targetId"=321 limit 1`,
      );
      await expect(
        admin(ADMIN).adminTakedown({
          targetType: "post",
          targetId: 321,
          reason: "spam",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(
        (
          await q(
            `select * from circles_app."contentTakedowns" where "targetId"=321 limit 1`,
          )
        ).rows,
      ).toEqual(before.rows);
      expect(
        (
          await q(
            `select action from circles_app."safetyAdminActions" limit 10`,
          )
        ).rows,
      ).toEqual([]);
      // App restore remains a no-op for author tombstones; new Admin-native
      // restore additionally refuses them rather than lifting them.
      await admin(ADMIN).adminRestore({ targetType: "post", targetId: 321 });
      const row = await q(
        `select source from circles_app."contentTakedowns" where "targetId"=321`,
      );
      expect(row.rows).toEqual([{ source: "author_deleted" }]);
    });

    it("hides taken-down comments and messages, including inbox previews", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (320,${ADULT_A},'post')`,
      );
      await q(
        `insert into circles_app.comments (id,"postId","authorId",text) values (420,320,${ADULT_B},'bad'),(421,320,${ADULT_C},'ok')`,
      );
      await admin(ADMIN).adminTakedown({
        targetType: "comment",
        targetId: 420,
        reason: "abuse",
      });
      const comments = (await social(ADULT_A).commentsPage({ postId: 320 }))
        .items;
      expect(comments.map((c) => c.id)).toEqual([421]);
      const feed = await social(ADULT_A).feedPage({ filter: "for-you" });
      expect(feed.items[0]?.comments).toBe(1);

      await q(
        `insert into circles_app.follows ("followerId","followingId") values (${ADULT_A},${ADULT_B}),(${ADULT_B},${ADULT_A})`,
      );
      const thread = await social(ADULT_A).openDirect({ userId: ADULT_B });
      await social(ADULT_A).sendMessage({
        conversationId: thread.id,
        text: "hello",
      });
      const bad = await social(ADULT_B).sendMessage({
        conversationId: thread.id,
        text: "abusive",
      });
      await admin(ADMIN).adminTakedown({
        targetType: "message",
        targetId: bad.id,
        reason: "abuse",
      });
      for (const viewer of [ADULT_A, ADULT_B]) {
        const msgs = await social(viewer).messages({
          conversationId: thread.id,
        });
        expect(msgs.map((m) => m.text)).toEqual(["hello"]);
        const inbox = await social(viewer).conversationsPage({});
        expect(JSON.stringify(inbox)).not.toContain("abusive");
      }
    });

    it("ends and hides a taken-down live stream", async () => {
      await q(
        `insert into circles_app.streams (id,"hostId",title,status,"lastHeartbeatAt","readyAt") values (510,${ADULT_C},'bad live','live',now(),now())`,
      );
      expect((await live(ADULT_A).list()).map((s) => s.id)).toEqual([510]);
      await admin(ADMIN).adminTakedown({
        targetType: "live_stream",
        targetId: 510,
        reason: "nudity",
      });
      expect(await live(ADULT_A).list()).toEqual([]);
      const row = await q(
        `select status from circles_app.streams where id=510`,
      );
      expect(row.rows[0].status).toBe("ended");
    });

    it("suspends an account server-side: no social access, hidden from everyone, live ended", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (330,${ADULT_B},'by B')`,
      );
      await q(
        `insert into circles_app.streams (id,"hostId",title,status,"lastHeartbeatAt","readyAt") values (520,${ADULT_B},'B live','live',now(),now())`,
      );
      await safety(ADULT_A).report({
        targetType: "user",
        targetId: ADULT_B,
        reason: "Something else",
      });
      const [report] = await queue();
      await admin(ADMIN).adminResolve({
        reportId: report!.id,
        action: "suspend",
      });

      await expect(social(ADULT_B).conversationsPage({})).rejects.toMatchObject(
        {
          code: "FORBIDDEN",
        },
      );
      // Phase 1.6: reads are gated as well, so a suspended account is refused outright.
      await expect(
        social(ADULT_B).feedPage({ filter: "for-you" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        social(ADULT_B).sendMessage({ conversationId: 1, text: "x" }),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(onboarding(ADULT_B).ageStatus()).resolves.toEqual({
        state: "suspended",
      });
      await expect(
        social(ADULT_A).profile({ id: ADULT_B }),
      ).resolves.toBeNull();
      const feed = await social(ADULT_A).feedPage({ filter: "for-you" });
      expect(feed.items.map((p) => p.id)).not.toContain(330);
      expect(await live(ADULT_A).list()).toEqual([]);
      expect(
        (await q(`select status from circles_app.streams where id=520`)).rows[0]
          .status,
      ).toBe("ended");

      await admin(ADMIN).adminUnsuspend({ userId: ADULT_B, note: "appeal" });
      await expect(
        social(ADULT_A).profile({ id: ADULT_B }),
      ).resolves.not.toBeNull();
      await expect(onboarding(ADULT_B).ageStatus()).resolves.toEqual({
        state: "accepted",
        band: "adult",
      });
    });

    it("refuses to suspend yourself or another admin, and keeps the audit log append-only", async () => {
      await expect(
        admin(ADMIN).adminSuspend({ userId: ADMIN, reason: "oops" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await q(`update circles_app.users set role='admin' where id=${ADULT_C}`);
      await expect(
        admin(ADMIN).adminSuspend({ userId: ADULT_C, reason: "rogue" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await admin(ADMIN).adminSuspend({ userId: ADULT_B, reason: "spam" });
      const tryChange = async (statement: string) => {
        try {
          await fixture.db.execute(
            (await import("drizzle-orm")).sql.raw(statement),
          );
          return "no error";
        } catch (error) {
          const cause = (error as { cause?: { message?: string } }).cause;
          return String(cause?.message ?? (error as Error).message);
        }
      };
      expect(
        await tryChange(
          `update circles_app."safetyAdminActions" set note='edited'`,
        ),
      ).toMatch(/permission denied/);
      expect(
        await tryChange(`delete from circles_app."safetyAdminActions"`),
      ).toMatch(/permission denied/);
    });

    it("a re-report never re-opens a resolved report or erases the admin's review", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (340,${ADULT_B},'target post')`,
      );
      await social(ADULT_A).report({ postId: 340, reason: "hate" });
      const [report] = await queue();
      await admin(ADMIN).adminResolve({
        reportId: report!.id,
        action: "dismiss",
        note: "not a violation",
      });
      expect(await queue("dismissed")).toHaveLength(1);

      // Re-reporting the same target refreshes the reason but leaves the resolution alone.
      await expect(
        social(ADULT_A).report({ postId: 340, reason: "spam" }),
      ).resolves.toEqual({ success: true });
      expect(await queue("dismissed")).toHaveLength(1);
      const [resolved] = await queue("dismissed");
      expect(resolved?.reason).toBe("spam");
      expect(await queue("open")).toEqual([]);
      // The admin's review fields survive at the storage layer (the queue item shape does
      // not expose them).
      const stored = await fixture.db.execute(
        (await import("drizzle-orm")).sql.raw(
          `select "reviewedBy", "resolutionNote" from circles_app."safetyReports" where id = ${resolved?.id}`,
        ),
      );
      const row = stored.rows[0] as {
        reviewedBy: number;
        resolutionNote: string;
      };
      expect(row.reviewedBy).toBe(ADMIN);
      expect(row.resolutionNote).toBe("not a violation");
    });

    it("re-reports count against the reporter's daily budget", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (341,${ADULT_B},'post a'),(342,${ADULT_B},'post b')`,
      );
      await social(ADULT_A).report({ postId: 341, reason: "hate" });
      await social(ADULT_A).report({ postId: 342, reason: "hate" });
      // Re-filing the same target creates no new report row. It must still spend budget:
      // 28 re-reports of one target bring the day to the limit with no new reports at all.
      for (let i = 0; i < 28; i++) {
        await social(ADULT_A).report({ postId: 341, reason: `hate ${i}` });
      }
      const reports = await q(
        `select count(*)::int as total from circles_app."safetyReports" where "reporterId" = ${ADULT_A}`,
      );
      expect(reports.rows[0].total).toBe(2);
      // The next filing is refused, even though it is only another re-report.
      await expect(
        social(ADULT_A).report({ postId: 342, reason: "spam" }),
      ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    });
  },
);
