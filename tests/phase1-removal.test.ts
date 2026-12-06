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
import { postCardSource } from "./helpers/post-card-source";
import { chatScreenSource } from "./helpers/chat-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { confirmAge } = await import("../server/age-service");
const { socialRouter } = await import("../server/social-router");
const { safetyRouter } = await import("../server/safety-router");
const { softDeleteContent, restoreCircleModerationRemoval } =
  await import("../server/content-removal");

function dobYearsAgo(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "Author deletion and soft-delete removal against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const ctx = (id: number, role: "user" | "admin" = "user") => ({
      user: { id, role } as never,
      req: {} as never,
      res: {} as never,
    });
    const social = (id: number) => socialRouter.createCaller(ctx(id));
    const admin = (id: number) => safetyRouter.createCaller(ctx(id, "admin"));
    const AUTHOR = 1;
    const OTHER = 2;
    const MODERATOR = 3;
    const ADMIN = 9;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);

    async function seedCircleContent(
      role: "owner" | "moderator",
      space: "teen" | "adult" = "teen",
    ) {
      if (space === "teen") {
        await q(
          `update circles_app."userAgeRecords" set "dateOfBirth"=(current_date - interval '17 years')::date where "userId" in (${AUTHOR},${OTHER},${MODERATOR})`,
        );
      }
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (80,$1,'Club','x','Art','public',$2)`,
        [role === "owner" ? MODERATOR : OTHER, space],
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values (80,${OTHER},$1),(80,${MODERATOR},$2),(80,${AUTHOR},'member')`,
        [role === "owner" ? "member" : "owner", role],
      );
      await q(`update circles_app.posts set "circleId"=80 where id=500`);
      await q(
        `insert into circles_app.conversations (id,kind,"circleId") values (700,'circle',80)`,
      );
      await q(
        `insert into circles_app.messages (id,"conversationId","authorId",text) values (800,700,${AUTHOR},'mine'),(801,700,${OTHER},'theirs')`,
      );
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
      for (const id of [AUTHOR, OTHER, MODERATOR, ADMIN]) {
        await confirmAge(id, dobYearsAgo(30));
      }
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (500,${OTHER},'a post')`,
      );
      await q(
        `insert into circles_app.comments (id,"postId","authorId",text) values (600,500,${AUTHOR},'my comment'),(601,500,${OTHER},'their comment')`,
      );
    }, 60_000);

    it("lets an author delete their own comment, keeps the row as evidence, and hides it from everyone", async () => {
      await social(AUTHOR).deleteComment({ commentId: 600 });
      for (const viewer of [AUTHOR, OTHER]) {
        const list = (await social(viewer).commentsPage({ postId: 500 })).items;
        expect(list.map((c) => c.id)).toEqual([601]);
      }
      expect(
        (
          await q(
            `select count(*)::int n from circles_app.comments where id=600`,
          )
        ).rows[0].n,
      ).toBe(1);
      const take = await q(
        `select reason, "takenDownBy" from circles_app."contentTakedowns" where "targetType"='comment' and "targetId"=600`,
      );
      expect(take.rows).toEqual([
        { reason: "author_deleted", takenDownBy: AUTHOR },
      ]);
      // Deleting twice is refused, not repeated.
      await expect(
        social(AUTHOR).deleteComment({ commentId: 600 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("refuses to let someone else delete a comment, and does not reveal it exists to outsiders", async () => {
      await expect(
        social(AUTHOR).deleteComment({ commentId: 601 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(
        (await social(OTHER).commentsPage({ postId: 500 })).items
          .map((c) => c.id)
          .sort(),
      ).toEqual([600, 601]);
    });

    it("lets a circle moderator remove a comment on a circle post, but not a plain member", async () => {
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (80,${OTHER},'Club','x','Art','public','adult')`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values (80,${OTHER},'owner'),(80,${MODERATOR},'moderator'),(80,${AUTHOR},'member')`,
      );
      await q(`update circles_app.posts set "circleId"=80 where id=500`);
      await q(
        `insert into circles_app.comments (id,"postId","authorId",text) values (602,500,${OTHER},'rude')`,
      );
      await expect(
        social(AUTHOR).deleteComment({ commentId: 602 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await social(MODERATOR).deleteComment({ commentId: 602 });
      const take = await q(
        `select reason from circles_app."contentTakedowns" where "targetType"='comment' and "targetId"=602`,
      );
      expect(take.rows).toEqual([{ reason: "moderator_removed" }]);
    });

    it.each(["owner", "moderator"] as const)(
      "denies an aged-out Teen circle %s removal of others' comments and circle messages",
      async (role) => {
        await seedCircleContent(role);
        // Simulate the eighteenth birthday without removing the stale membership or role.
        await q(
          `update circles_app."userAgeRecords" set "dateOfBirth"=(current_date - interval '18 years')::date where "userId"=${MODERATOR}`,
        );

        await expect(
          social(MODERATOR).deleteComment({ commentId: 601 }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(
          social(MODERATOR).deleteMessage({ messageId: 801 }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        expect(
          (await q(`select id from circles_app."contentTakedowns"`)).rows,
        ).toEqual([]);
        expect(
          (
            await q(
              `select role from circles_app.memberships where "circleId"=80 and "userId"=${MODERATOR}`,
            )
          ).rows,
        ).toEqual([{ role }]);
      },
    );

    it.each([
      ["owner", "teen"],
      ["moderator", "teen"],
      ["owner", "adult"],
      ["moderator", "adult"],
    ] as const)(
      "lets a current %s in %s space remove others' comments and circle messages",
      async (role, space) => {
        await seedCircleContent(role, space);
        await social(MODERATOR).deleteComment({ commentId: 601 });
        await social(MODERATOR).deleteMessage({ messageId: 801 });
        expect(
          (
            await q(
              `select "targetType", "targetId", reason, "takenDownBy" from circles_app."contentTakedowns" order by "targetType"`,
            )
          ).rows,
        ).toEqual([
          {
            targetType: "comment",
            targetId: 601,
            reason: "moderator_removed",
            takenDownBy: MODERATOR,
          },
          {
            targetType: "message",
            targetId: 801,
            reason: "moderator_removed",
            takenDownBy: MODERATOR,
          },
        ]);
      },
    );

    it("lets aged-out authors delete their own comments and circle or direct messages after leaving", async () => {
      await seedCircleContent("moderator");
      await q(
        `insert into circles_app.conversations (id,kind,"directKey") values (701,'direct','${AUTHOR}:${OTHER}')`,
      );
      await q(
        `insert into circles_app."conversationParticipants" ("conversationId","userId") values (701,${AUTHOR}),(701,${OTHER})`,
      );
      await q(
        `insert into circles_app.messages (id,"conversationId","authorId",text) values (802,701,${AUTHOR},'old direct message')`,
      );
      await q(
        `update circles_app."userAgeRecords" set "dateOfBirth"=(current_date - interval '18 years')::date where "userId"=${AUTHOR}`,
      );
      await q(
        `delete from circles_app.memberships where "circleId"=80 and "userId"=${AUTHOR}`,
      );
      await q(
        `delete from circles_app."conversationParticipants" where "conversationId"=701 and "userId"=${AUTHOR}`,
      );

      await social(AUTHOR).deleteComment({ commentId: 600 });
      await social(AUTHOR).deleteMessage({ messageId: 800 });
      await social(AUTHOR).deleteMessage({ messageId: 802 });
      expect(
        (
          await q(
            `select "targetType", "targetId", reason, "takenDownBy" from circles_app."contentTakedowns" order by "targetType", "targetId"`,
          )
        ).rows,
      ).toEqual([
        {
          targetType: "comment",
          targetId: 600,
          reason: "author_deleted",
          takenDownBy: AUTHOR,
        },
        ...[800, 802].map((targetId) => ({
          targetType: "message",
          targetId,
          reason: "author_deleted",
          takenDownBy: AUTHOR,
        })),
      ]);
    });

    it.each(["owner", "moderator"] as const)(
      "does not give a circle %s authority to remove others' direct messages",
      async (role) => {
        await seedCircleContent(role, "adult");
        await q(
          `insert into circles_app.conversations (id,kind,"directKey") values (701,'direct','${AUTHOR}:${OTHER}')`,
        );
        await q(
          `insert into circles_app."conversationParticipants" ("conversationId","userId") values (701,${AUTHOR}),(701,${OTHER})`,
        );
        await q(
          `insert into circles_app.messages (id,"conversationId","authorId",text) values (802,701,${AUTHOR},'private')`,
        );
        await expect(
          social(MODERATOR).deleteMessage({ messageId: 802 }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        expect(
          (await q(`select id from circles_app."contentTakedowns"`)).rows,
        ).toEqual([]);
      },
    );

    it.each(["comment", "message"] as const)(
      "rechecks space after acquiring the circle lock before moderator %s removal",
      async (targetType) => {
        await seedCircleContent("moderator");
        const locker = await fixture.pool.connect();
        let removal: Promise<unknown> | undefined;
        try {
          await locker.query("BEGIN");
          await locker.query(
            `select id from circles_app.circles where id=80 for update`,
          );
          await locker.query(
            `update circles_app."userAgeRecords" set "dateOfBirth"=(current_date - interval '18 years')::date where "userId"=${MODERATOR}`,
          );
          removal = (
            targetType === "comment"
              ? social(MODERATOR).deleteComment({ commentId: 601 })
              : social(MODERATOR).deleteMessage({ messageId: 801 })
          ).catch((error: unknown) => error);
          let waiting = false;
          for (let attempt = 0; attempt < 100; attempt++) {
            const result = await q(
              `select pid from pg_stat_activity where application_name='circles-safety-fixture' and wait_event_type='Lock' and query like '%"circles_app"."circles"%for update%'`,
            );
            if (result.rows.length > 0) {
              waiting = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          expect(waiting).toBe(true);
          await locker.query("COMMIT");
          expect(await removal).toMatchObject({ code: "NOT_FOUND" });
          expect(
            (await q(`select id from circles_app."contentTakedowns"`)).rows,
          ).toEqual([]);
        } finally {
          await locker.query("ROLLBACK");
          locker.release();
          await removal;
        }
      },
    );

    it("lets an author delete their own message and refuses to delete the other person's", async () => {
      await q(
        `insert into circles_app.follows ("followerId","followingId") values (${AUTHOR},${OTHER}),(${OTHER},${AUTHOR})`,
      );
      const thread = await social(AUTHOR).openDirect({ userId: OTHER });
      const mine = await social(AUTHOR).sendMessage({
        conversationId: thread.id,
        text: "oops wrong chat",
      });
      const theirs = await social(OTHER).sendMessage({
        conversationId: thread.id,
        text: "hello back",
      });
      await expect(
        social(AUTHOR).deleteMessage({ messageId: theirs.id }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await social(AUTHOR).deleteMessage({ messageId: mine.id });
      for (const viewer of [AUTHOR, OTHER]) {
        const msgs = await social(viewer).messages({
          conversationId: thread.id,
        });
        expect(msgs.map((m) => m.text)).toEqual(["hello back"]);
      }
      expect(
        (
          await q(
            `select count(*)::int n from circles_app.messages where id=${mine.id}`,
          )
        ).rows[0].n,
      ).toBe(1);
    });

    it("soft-deletes a circle-moderated post, keeps it as evidence, and restores it only for circle removals", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (501,${OTHER},'p1'),(502,${OTHER},'p2')`,
      );
      await softDeleteContent(fixture.db as never, {
        targetType: "post",
        targetId: 501,
        removedBy: MODERATOR,
        reason: "circle_moderation",
      });
      await softDeleteContent(fixture.db as never, {
        targetType: "post",
        targetId: 502,
        removedBy: ADMIN,
        reason: "moderator_removed",
      });
      const feed = await social(AUTHOR).feedPage({ filter: "for-you" });
      expect(feed.items.map((p) => p.id)).toEqual([500]);
      expect(
        (
          await q(
            `select count(*)::int n from circles_app.posts where id in (501,502)`,
          )
        ).rows[0].n,
      ).toBe(2);

      await restoreCircleModerationRemoval(fixture.db as never, 501);
      await restoreCircleModerationRemoval(fixture.db as never, 502);
      const after = await social(AUTHOR).feedPage({ filter: "for-you" });
      expect(after.items.map((p) => p.id).sort()).toEqual([500, 501]);
    });

    it("keeps admin takedown and author deletion working together on the same item", async () => {
      await social(AUTHOR).deleteComment({ commentId: 600 });
      await admin(ADMIN).adminTakedown({
        targetType: "comment",
        targetId: 600,
        reason: "abuse",
      });
      expect(
        (
          await q(
            `select count(*)::int n from circles_app."contentTakedowns" where "targetId"=600`,
          )
        ).rows[0].n,
      ).toBe(1);
    });
  },
);

describe("report and delete controls (static wiring)", () => {
  it("offers report on every content type and delete on own comments and messages", async () => {
    expect(sourceWithDataHooks("components/report-controls.tsx")).toMatch(
      /safety\.report/,
    );
    expect(postCardSource()).toMatch(/targetType="comment"/);
    expect(postCardSource()).toMatch(/user\?\.id !== post\.author\.id/);
    expect(chatScreenSource()).toMatch(/targetType="message"/);
    // People are reported from the shared "⋯" safety menu in direct chats and on profiles.
    expect(chatScreenSource()).toMatch(/<PersonSafetyMenu/);
    expect(sourceWithDataHooks("components/profile-screen.tsx")).toMatch(
      /<PersonSafetyMenu/,
    );
    expect(sourceWithDataHooks("components/person-safety-menu.tsx")).toMatch(
      /targetType: "user"/,
    );
    expect(sourceWithDataHooks("app/live/[id].tsx")).toMatch(
      /targetType="live_stream"/,
    );
  });
});
