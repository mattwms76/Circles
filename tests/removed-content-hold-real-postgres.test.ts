import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { existsSync } from "node:fs";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { confirmAge } = await import("../server/age-service");
const { softDeleteContent, restoreCircleModerationRemoval } =
  await import("../server/content-removal");
const { restoreContent, takedownContent } =
  await import("../server/safety-service");
const {
  submitModerationAppeal,
  decideModerationAppeal,
  getModerationCaseDetail,
} = await import("../server/moderation-service");
const { purgeDueRemovedContent, selectDueRemovedPosts, purgeRemovedPost } =
  await import("../server/removed-content-purge");
const {
  resetRemovedContentHoldProbe,
  loadTakedownHold,
  removedContentHoldReady,
} = await import("../server/removed-content-hold");
const { resetPostVideoPosterSchemaProbe } =
  await import("../server/post-video-posters");
const { REMOVED_CONTENT_HOLD_DAYS } =
  await import("../shared/removed-content-hold");

const AUTHOR = 1;
const OWNER = 2;
const MODERATOR = 3;
const ADMIN = 9;
const CIRCLE = 80;
const POST = 500;
const CASE = 40;
const MEDIA_KEY =
  "social-encrypted/1/51254ad6-e0ca-4991-a794-730895400bff.jpg.enc";
const POSTER_KEY =
  "social-encrypted/1/7a3f3b7e-2b1c-4d7e-9f4a-0c1d2e3f4a5b.jpg.enc";
const MEDIA = `/media/${MEDIA_KEY}`;
const POSTER = `/media/${POSTER_KEY}`;

function adultDob(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "90-day hold on removed content against real PostgreSQL (migration 0060)",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);
    const db = () => fixture.db as never;

    async function takedown(targetType = "post", targetId = POST) {
      const rows = await q(
        `select source, "purgedAt", "purgeAfter", ("purgeAfter" - "createdAt") = make_interval(days => ${REMOVED_CONTENT_HOLD_DAYS}) as ninety
         from circles_app."contentTakedowns" where "targetType"=$1 and "targetId"=$2`,
        [targetType, targetId],
      );
      return rows.rows[0] as
        | {
            source: string;
            purgedAt: Date | null;
            purgeAfter: Date;
            ninety: boolean;
          }
        | undefined;
    }
    const expireHold = (targetType = "post", targetId = POST) =>
      q(
        `update circles_app."contentTakedowns" set "purgeAfter" = now() - interval '1 minute'
         where "targetType"=$1 and "targetId"=$2`,
        [targetType, targetId],
      );
    const postExists = async () =>
      (await q(`select 1 from circles_app.posts where id=${POST}`)).rows
        .length === 1;

    async function removeByModerator() {
      await softDeleteContent(fixture.db as never, {
        targetType: "post",
        targetId: POST,
        removedBy: MODERATOR,
        reason: "circle_moderation",
      });
      await q(
        `insert into circles_app."moderationCases" (id,"circleId","postId","sourcePostId","subjectUserId",status,"reportCount","resolvedAt")
         overriding system value values (${CASE},${CIRCLE},${POST},${POST},${AUTHOR},'removed',1,now())`,
      );
    }
    const appeal = (reason = "please reconsider") =>
      submitModerationAppeal(AUTHOR, {
        circleId: CIRCLE,
        viewerScope: AUTHOR,
        caseId: CASE,
        reason,
      });

    beforeAll(async () => {
      // Cohort: unchanged frozen b22 source through 0060, including exact G11 catalog.
      fixture = await startSafetyPostgres("source-b22-hold");
      seam.db = fixture.db;
      resetRemovedContentHoldProbe();
      resetPostVideoPosterSchemaProbe();
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      await q(
        `truncate circles_app.users, circles_app.streams, circles_app."contentTakedowns",
           circles_app."safetyAdminActions", circles_app."mediaDeletionJobs" restart identity cascade`,
      );
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,9) i`,
      );
      await q(`update circles_app.users set role='admin' where id=${ADMIN}`);
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,9) i`,
      );
      for (const id of [AUTHOR, OWNER, MODERATOR, ADMIN])
        await confirmAge(id, adultDob(30));
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (${CIRCLE},${OWNER},'Club','x','Art','public','adult')`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values (${CIRCLE},${OWNER},'owner'),(${CIRCLE},${MODERATOR},'moderator'),(${CIRCLE},${AUTHOR},'member')`,
      );
      await q(
        `insert into circles_app.posts (id,"authorId","circleId",text,media) values (${POST},${AUTHOR},${CIRCLE},'a post','${MEDIA}')`,
      );
      await q(
        `insert into circles_app."postVideoPosters" ("postId",poster) values (${POST},'${POSTER}')`,
      );
      await q(
        `insert into circles_app.comments (id,"postId","authorId",text) values (600,${POST},${OWNER},'a comment')`,
      );
    }, 60_000);

    it("certifies the actual source catalog, runs as runtime, and refuses catalog drift after success", async () => {
      expect(await removedContentHoldReady(db())).toBe(true);
      const { sql } = await import("drizzle-orm");
      const identity = await fixture.db.execute(
        sql`select current_user as role limit 1`,
      );
      expect(identity.rows).toEqual([{ role: "circles_app_runtime" }]);
      await q("drop index circles_app.content_takedowns_purge_due_idx");
      try {
        await expect(removedContentHoldReady(db())).rejects.toMatchObject({
          code: "SERVICE_UNAVAILABLE",
        });
      } finally {
        await q(
          `create index content_takedowns_purge_due_idx on circles_app."contentTakedowns" ("purgeAfter") where "purgedAt" is null`,
        );
      }
      expect(await removedContentHoldReady(db())).toBe(true);
    });

    it("starts a 90-day hold when a post is removed", async () => {
      await removeByModerator();
      const row = await takedown();
      expect(row?.purgedAt).toBeNull();
      expect(row?.ninety).toBe(true);
    });

    it("does not purge a post whose hold has not ended", async () => {
      await removeByModerator();
      expect(await selectDueRemovedPosts(db(), 10)).toEqual([]);
      expect(await purgeDueRemovedContent(fixture.db as never)).toMatchObject({
        purged: 0,
      });
      expect(await postExists()).toBe(true);
    });

    it("purges a due post, queues its media and poster, keeps the moderation record, and is idempotent", async () => {
      await removeByModerator();
      await softDeleteContent(fixture.db as never, {
        targetType: "comment",
        targetId: 600,
        removedBy: MODERATOR,
        reason: "moderator_removed",
      });
      await expireHold();
      expect(await selectDueRemovedPosts(db(), 10)).toEqual([
        { takedownId: expect.any(Number), postId: POST },
      ]);
      expect(await purgeDueRemovedContent(fixture.db as never)).toMatchObject({
        purged: 1,
        failed: 0,
      });
      expect(await postExists()).toBe(false);
      expect((await takedown())?.purgedAt).toBeInstanceOf(Date);
      expect((await takedown("comment", 600))?.purgedAt).toBeInstanceOf(Date);
      const jobs = await q(
        `select "storageKey", reason from circles_app."mediaDeletionJobs" order by "storageKey"`,
      );
      expect(jobs.rows).toEqual(
        [MEDIA_KEY, POSTER_KEY]
          .sort()
          .map((storageKey) => ({ storageKey, reason: "moderation_removed" })),
      );
      const modCase = await q(
        `select "postId","sourcePostId",status from circles_app."moderationCases" where id=${CASE}`,
      );
      expect(modCase.rows).toEqual([
        { postId: null, sourcePostId: POST, status: "removed" },
      ]);
      const audit = await q(
        `select "adminId", action, "targetType", "targetId", note from circles_app."safetyAdminActions"`,
      );
      expect(audit.rows).toEqual([
        {
          adminId: null,
          action: "purge",
          targetType: "post",
          targetId: POST,
          note: "retention_expired",
        },
      ]);
      // A second run, and a direct retry of the same takedown, change nothing.
      expect(await purgeDueRemovedContent(fixture.db as never)).toMatchObject({
        purged: 0,
      });
      const id = (
        await q(
          `select id from circles_app."contentTakedowns" where "targetType"='post'`,
        )
      ).rows[0].id as number;
      expect(
        await fixture.db.transaction((tx) => purgeRemovedPost(tx as never, id)),
      ).toBe("skipped");
      expect(
        (
          await q(
            `select count(*)::int n from circles_app."safetyAdminActions"`,
          )
        ).rows[0].n,
      ).toBe(1);
    });

    it("keeps a post held past its deadline while an appeal is pending, then purges it once upheld", async () => {
      await removeByModerator();
      await appeal();
      await expireHold();
      expect(await selectDueRemovedPosts(db(), 10)).toEqual([]);
      const id = (
        await q(
          `select id from circles_app."contentTakedowns" where "targetType"='post'`,
        )
      ).rows[0].id as number;
      expect(
        await fixture.db.transaction((tx) => purgeRemovedPost(tx as never, id)),
      ).toBe("skipped");
      expect(await postExists()).toBe(true);
      await decideModerationAppeal(OWNER, {
        circleId: CIRCLE,
        viewerScope: OWNER,
        caseId: CASE,
        decision: "uphold",
        note: "",
      });
      expect(await purgeDueRemovedContent(fixture.db as never)).toMatchObject({
        purged: 1,
      });
      expect(await postExists()).toBe(false);
    });

    it("never purges a restored post", async () => {
      await removeByModerator();
      await expireHold();
      await restoreContent(ADMIN, "post", POST, "mistake");
      expect(await takedown()).toBeUndefined();
      expect(await purgeDueRemovedContent(fixture.db as never)).toMatchObject({
        purged: 0,
      });
      expect(await postExists()).toBe(true);
    });

    it("accepts an appeal only before the hold ends", async () => {
      await removeByModerator();
      const hold = await loadTakedownHold(db(), "post", POST);
      expect(hold).toMatchObject({ ready: true, hold: { appealOpen: true } });
      await expireHold();
      await expect(appeal()).rejects.toMatchObject({
        code: "CONFLICT",
        message: "The appeal window for this removal has closed",
      });
      expect(
        (await q(`select count(*)::int n from circles_app."moderationAppeals"`))
          .rows[0].n,
      ).toBe(0);
    });

    it("refuses an appeal once the post is purged, and shows moderators the hold", async () => {
      await removeByModerator();
      const before = await getModerationCaseDetail(OWNER, {
        circleId: CIRCLE,
        viewerScope: OWNER,
        caseId: CASE,
      });
      expect(before.hold).toMatchObject({ purgedAt: null });
      await expireHold();
      await purgeDueRemovedContent(fixture.db as never);
      await expect(appeal()).rejects.toMatchObject({ code: "CONFLICT" });
      const after = await getModerationCaseDetail(OWNER, {
        circleId: CIRCLE,
        viewerScope: OWNER,
        caseId: CASE,
      });
      expect(after.hold?.purgedAt).toEqual(expect.any(String));
    });

    it("refuses admin restore and an overturned appeal once the content is purged", async () => {
      await removeByModerator();
      await expireHold();
      await purgeDueRemovedContent(fixture.db as never);
      await expect(
        restoreContent(ADMIN, "post", POST, "too late"),
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: expect.stringContaining("permanently deleted"),
      });
      await expect(
        fixture.db.transaction((tx) =>
          restoreCircleModerationRemoval(tx as never, POST),
        ),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      // The tombstone is untouched.
      expect((await takedown())?.purgedAt).toBeInstanceOf(Date);
    });

    it("lets an overturned appeal restore a held post", async () => {
      await removeByModerator();
      await appeal();
      await decideModerationAppeal(OWNER, {
        circleId: CIRCLE,
        viewerScope: OWNER,
        caseId: CASE,
        decision: "overturn",
        note: "",
      });
      expect(await takedown()).toBeUndefined();
      expect(await postExists()).toBe(true);
    });

    it("keeps the first removal's clock when an admin takes over a circle removal", async () => {
      await removeByModerator();
      await q(
        `update circles_app."contentTakedowns" set "createdAt" = now() - interval '10 days', "purgeAfter" = now() + interval '80 days'`,
      );
      const before = (await takedown())!.purgeAfter.getTime();
      await takedownContent(ADMIN, "post", POST, "policy");
      const after = await takedown();
      expect(after?.source).toBe("admin");
      expect(after?.purgeAfter.getTime()).toBe(before);
    });

    it("purges an author-deleted post held for an open case on the same clock", async () => {
      await softDeleteContent(fixture.db as never, {
        targetType: "post",
        targetId: POST,
        removedBy: AUTHOR,
        reason: "author_deleted",
      });
      expect((await takedown())?.ninety).toBe(true);
      await expireHold();
      expect(await purgeDueRemovedContent(fixture.db as never)).toMatchObject({
        purged: 1,
      });
    });

    it("keeps a taken-down story through the story purge until its hold ends", async () => {
      const inserted = await q(
        `insert into circles_stories.stories ("authorId","operationId","payloadHash",text,"mediaType","createdAt","expiresAt")
         values (${AUTHOR},'0b0f5a5e-7a43-4c39-9a52-3d2f3f4a5b6c','${"a".repeat(64)}','held','text',now()-interval '20 days',now()-interval '19 days')
         returning id`,
      );
      const storyId = inserted.rows[0].id as number;
      await takedownContent(ADMIN, "story", storyId, "policy");
      expect(
        (await q(`select circles_stories.purge_expired_stories() n`)).rows[0].n,
      ).toBe(0);
      await expireHold("story", storyId);
      expect(
        (await q(`select circles_stories.purge_expired_stories() n`)).rows[0].n,
      ).toBe(1);
      expect((await takedown("story", storyId))?.purgedAt).toBeInstanceOf(Date);
      const audit = await q(
        `select "adminId", action from circles_app."safetyAdminActions" where "targetType"='story' and action='purge'`,
      );
      expect(audit.rows).toEqual([{ adminId: null, action: "purge" }]);
      await expect(
        restoreContent(ADMIN, "story", storyId),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
  },
);

describe.skipIf(!hasSafetyPostgres)(
  "removed content before migration 0060 is applied",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    beforeAll(async () => {
      // Cohort: the unchanged frozen source prefix, stopping BEFORE any 0060 statement.
      fixture = await startSafetyPostgres("source-b22-before-0060");
      seam.db = fixture.db;
      resetRemovedContentHoldProbe();
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      resetRemovedContentHoldProbe();
      await fixture?.stop();
    }, 30_000);

    it("has genuinely absent 0060 markers and residue, not a partially installed successor", async () => {
      const rows = await fixture.pool.query(`select
        (select count(*)::int from pg_catalog.pg_attribute
          where attrelid='circles_app."contentTakedowns"'::regclass
            and attname in ('purgeAfter','purgedAt') and not attisdropped) as markers,
        to_regclass('circles_app.content_takedowns_purge_due_idx') is null as no_due_index,
        not exists (select 1 from pg_catalog.pg_constraint
          where conrelid='circles_app."contentTakedowns"'::regclass
            and conname='content_takedowns_purged_after_created_check') as no_hold_constraint,
        not exists (select 1 from pg_catalog.pg_constraint
          where conrelid='circles_app."safetyAdminActions"'::regclass
            and strpos(pg_get_constraintdef(oid),'purge')>0) as no_purge_action
        limit 1`);
      expect(rows.rows).toEqual([
        {
          markers: 0,
          no_due_index: true,
          no_hold_constraint: true,
          no_purge_action: true,
        },
      ]);
      expect(await removedContentHoldReady(fixture.db as never)).toBe(false);
    });

    it("still records removals and restores, and the purge job stays idle", async () => {
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name) values (1,'s-1','A'),(9,'s-9','Admin')`,
      );
      // A claimed context role is not authority; production rechecks this stored role.
      await fixture.pool.query(
        `update circles_app.users set role='admin' where id=${ADMIN}`,
      );
      await fixture.pool.query(
        `insert into circles_app.posts (id,"authorId",text) values (${POST},1,'p')`,
      );
      await softDeleteContent(fixture.db as never, {
        targetType: "post",
        targetId: POST,
        removedBy: 1,
        reason: "author_deleted",
      });
      const before = await fixture.pool.query(
        `select * from circles_app."contentTakedowns" where "targetId"=$1 limit 1`,
        [POST],
      );
      await expect(
        takedownContent(ADMIN, "post", POST, "policy"),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(
        (
          await fixture.pool.query(
            `select * from circles_app."contentTakedowns" where "targetId"=$1 limit 1`,
            [POST],
          )
        ).rows,
      ).toEqual(before.rows);
      expect(
        (
          await fixture.pool.query(
            `select action from circles_app."safetyAdminActions" limit 10`,
          )
        ).rows,
      ).toEqual([]);
      expect(await loadTakedownHold(fixture.db as never, "post", POST)).toEqual(
        { ready: false },
      );
      expect(await purgeDueRemovedContent(fixture.db as never)).toEqual({
        purged: 0,
        skipped: 0,
        failed: 0,
        schema: "missing_0060",
      });
      const rows = await fixture.pool.query(
        `select source from circles_app."contentTakedowns"`,
      );
      expect(rows.rows).toEqual([{ source: "author_deleted" }]);
    });
  },
);

describe.skipIf(!hasSafetyPostgres)(
  "owned safety fixture failure cleanup (narrow bootstrap cohort)",
  () => {
    it("closes a checked-out owner client and cluster even after a real failed assertion", async () => {
      const fixture = await startSafetyPostgres([
        "drizzle/postgres/0000_circles_app.sql",
      ]);
      let assertion: unknown;
      try {
        const client = await fixture.pool.connect();
        await client.query("begin");
        // Deliberately leave this exclusively owned lease checked out when an assertion fails.
        expect(1).toBe(2);
      } catch (error) {
        assertion = error;
      } finally {
        await fixture.stop();
      }
      expect(assertion).toBeInstanceOf(Error);
      expect(existsSync(fixture.root)).toBe(false);
      await fixture.stop(); // teardown is idempotent
    }, 120_000);

    it("removes the owned cluster after a real migration-loading failure", async () => {
      let failure: unknown;
      try {
        await startSafetyPostgres([
          "drizzle/postgres/0000_circles_app.sql",
          "tests/fixtures/intentionally-absent-safety-migration.sql",
        ]);
      } catch (error) {
        failure = error;
      }
      expect(failure).toMatchObject({
        code: "ENOENT",
        fixtureRoot: expect.any(String),
      });
      expect(existsSync((failure as { fixtureRoot: string }).fixtureRoot)).toBe(
        false,
      );
    }, 120_000);
  },
);
