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
import { createServer } from "node:http";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createTRPCClient, httpLink } from "@trpc/client";
import superjson from "superjson";
import { startPrivacyPostgres } from "./helpers/privacy-pg-fixture";

const seam = vi.hoisted(() => ({
  db: null as unknown,
  closed: [] as number[],
  removed: [] as { streamId: number; userId: number }[],
  sfu: false,
  targets: [] as { room: string; identity: string | null }[],
}));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
vi.mock("../server/live-handlers-shared", () => ({
  LIVE_LIST_CONCURRENCY: 4,
  reconcileLiveKitAuthority: vi.fn(),
  loadLiveTransportOrNull: () =>
    seam.sfu ? { kind: "sfu", livekit: {} } : null,
}));
// Provider calls are doubles; exact immutable targets and durable rows are real PG assertions.
vi.mock("../server/livekit-config", async (original) => ({
  ...(await original<typeof import("../server/livekit-config")>()),
  loadLiveKitConfiguration: () =>
    seam.sfu
      ? {
          apiUrl: "https://provider.synthetic.invalid",
          apiKey: "synthetic",
          apiSecret: "synthetic",
          viewerLimit: 100,
        }
      : null,
}));
vi.mock("../server/livekit-rooms", async (original) => ({
  ...(await original<typeof import("../server/livekit-rooms")>()),
  executeLiveKitCleanup: vi.fn(
    async (
      _config: unknown,
      target: { room: string; identity: string | null },
    ) => {
      seam.targets.push({ room: target.room, identity: target.identity });
      const streamId = Number(/^circles-live-(\d+)/.exec(target.room)?.[1]);
      if (target.identity === null) seam.closed.push(streamId);
      else {
        const identity = /^circles-viewer-(\d+)-(\d+)-(\d+)$/.exec(
          target.identity,
        );
        if (identity)
          seam.removed.push({ streamId, userId: Number(identity[2]) });
      }
    },
  ),
}));
const { deleteAccount } = await import("../server/account-service");
const { deleteCircle } = await import("../server/social-circles-settings");
const { deletePost } = await import("../server/social-posts");
const { confirmAge } = await import("../server/age-service");
const { restoreContent } = await import("../server/safety-service");
const { hasStoryMediaAttachment, loadActiveStoryMediaReferences } =
  await import("../server/story-media-references");
const { drizzleMediaDeletionStore, drainMediaDeletionJobs } =
  await import("../server/media-deletion");
const { subscribeRealtime } = await import("../server/realtime-bus");
const { accountRouter } = await import("../server/account-router");

const CIRCLE = 50;
const KEY = "social-encrypted/2/00000000-0000-4000-8000-000000000001.jpg.enc";
const MEDIA = `/media/${KEY}`;
const uuid = (id: number) =>
  `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`;

describe("privacy lifecycle with real isolated restricted-role PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof startPrivacyPostgres>>;
  const q = (text: string, values: unknown[] = []) =>
    fixture.pool.query(text, values);
  const count = async (table: string, where = "true") =>
    (await q(`select count(*)::int n from ${table} where ${where} limit 1`))
      .rows[0].n;
  beforeAll(async () => {
    fixture = await startPrivacyPostgres();
    seam.db = fixture.db;
  }, 120_000);
  afterAll(async () => {
    seam.db = null;
    if (fixture) {
      const root = fixture.root;
      await fixture.stop();
      expect(existsSync(root)).toBe(false);
    }
  }, 30_000);
  beforeEach(async () => {
    seam.closed = [];
    seam.removed = [];
    seam.sfu = false;
    seam.targets = [];
    await q(
      `truncate circles_app.users, circles_app.streams, circles_app."liveViewers", circles_app."mediaDeletionJobs", circles_app."contentTakedowns", circles_app."safetyReports", circles_app."liveCleanupJobs" restart identity cascade`,
    );
    await q(`insert into circles_app.users (id,"openId",name,email,role) values
      (1,'synthetic-1','Owner','owner@example.test','user'),
      (2,'synthetic-2','Host','host@example.test','user'),
      (3,'synthetic-3','Viewer','viewer@example.test','user'),
      (4,'synthetic-4','Admin','admin@example.test','admin')`);
    await q(
      `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person'||i,'person'||i,'','' from generate_series(1,4) i`,
    );
    for (const id of [1, 2, 3, 4]) await confirmAge(id, "1990-01-01");
    await q(
      `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (50,1,'Private club','x','Art','private','adult')`,
    );
    await q(
      `insert into circles_app.memberships ("circleId","userId",role) values (50,1,'owner'),(50,2,'member'),(50,3,'member')`,
    );
  });
  async function seedLive() {
    await q(`insert into circles_app.streams (id,"hostId",title,status,"circleId","readyAt","lastHeartbeatAt","hostGeneration") values
      (70,2,'Private live','live',50,now(),now(),1),(71,1,'Owner global','live',null,now(),now(),1)`);
    await q(
      `insert into circles_app."activeHostLeases" ("hostId","streamId","lastHeartbeatAt") values (2,70,now()),(1,71,now())`,
    );
    await q(
      `insert into circles_app."liveViewers" ("streamId","userId",generation,"lastSeenAt") values (70,3,9,now()),(71,2,8,now())`,
    );
    await q(
      `insert into circles_app."userBlocks" ("blockerId","blockedId") values (1,2),(1,3)`,
    );
  }
  async function seedPost(id = 700, circleId: number | null = CIRCLE) {
    await q(
      `insert into circles_app.posts (id,"authorId","circleId",text,space) values ($1,2,$2,'evidence','adult')`,
      [id, circleId],
    );
  }
  async function seedStory(id = 800, ageDays = 0, deleted = false) {
    await q(
      `insert into circles_stories.stories (id,"authorId","circleId","operationId","payloadHash",text,media,"mediaType","createdAt","expiresAt","deletedAt",space)
      overriding system value values ($1,2,50,$2,$3,'story',$4,'photo',now()-($5::int * interval '1 day'),now()-($5::int * interval '1 day')+interval '1 day',case when $6 then now() else null end,'adult')`,
      [id, uuid(id), "a".repeat(64), MEDIA, ageDays, deleted],
    );
  }
  async function hold(type: "post" | "story", id: number, due = false) {
    await q(
      `insert into circles_app."contentTakedowns" ("targetType","targetId",reason,source,"createdAt","purgeAfter") values ($1,$2,'retained','admin',now()-interval '100 days',case when $3 then now()-interval '1 day' else now()+interval '1 day' end)`,
      [type, id, due],
    );
  }
  it.each([
    "open case",
    "pending appeal",
    "held post",
    "held story",
    "open Story report",
  ])(
    "blocks owner circle cascade for %s without ending streams or erasing evidence",
    async (kind) => {
      await seedLive();
      if (kind === "held story" || kind === "open Story report")
        await seedStory();
      else await seedPost();
      if (kind === "held post") await hold("post", 700);
      if (kind === "held story") await hold("story", 800);
      if (kind === "open case" || kind === "pending appeal") {
        await q(
          `insert into circles_app."moderationCases" (id,"circleId","postId","sourcePostId","subjectUserId",status,"reportCount") values (900,50,700,700,2,$1,1)`,
          [kind === "open case" ? "open" : "removed"],
        );
        if (kind === "pending appeal") {
          await q(
            `insert into circles_app."moderationAppeals" ("caseId","authorId",reason) values (900,2,'appeal')`,
          );
          // Case/source identity and appeal must survive even when postId was previously cleared.
          await q(`delete from circles_app.posts where id=700`);
        }
      }
      if (kind === "open Story report")
        await q(
          `insert into circles_app."safetyReports" ("reporterId","targetType","targetId","subjectUserId",reason,status) values (3,'story',800,2,'review','open')`,
        );
      await expect(deleteCircle(1, CIRCLE)).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
      });
      expect(await count("circles_app.circles", "id=50")).toBe(1);
      expect(
        await count(
          "circles_app.streams",
          "id=70 and status='live' and \"circleId\"=50",
        ),
      ).toBe(1);
      expect(seam.closed).toEqual([]);
      if (kind === "pending appeal")
        expect(
          await count('circles_app."moderationAppeals"', "status='pending'"),
        ).toBe(1);
    },
  );
  it("atomically rejects no-successor account deletion with held third-party evidence", async () => {
    await seedLive();
    await seedPost();
    await hold("post", 700);
    seam.sfu = true;
    await expect(
      deleteAccount(1, { confirmEmail: "owner@example.test" }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(await count("circles_app.users", "id=1")).toBe(1);
    expect(await count("circles_app.posts", "id=700")).toBe(1);
    expect(await count("circles_app.streams", "status='live'")).toBe(2);
    expect(seam.closed).toEqual([]);
  });
  it("database backstop refuses direct held-circle cascade and active SET NULL audience promotion", async () => {
    await seedPost();
    await hold("post", 700);
    await expect(
      q(`delete from circles_app.circles where id=50`),
    ).rejects.toMatchObject({ code: "23514" });
    await q(
      `update circles_app."contentTakedowns" set "purgedAt"=now() where "targetId"=700`,
    );
    await seedLive();
    await expect(
      q(`delete from circles_app.circles where id=50`),
    ).rejects.toMatchObject({ code: "23514" });
    expect(await count("circles_app.streams", 'id=70 and "circleId"=50')).toBe(
      1,
    );
  });
  it("serializes a newly committed hold before a concurrent physical circle deletion", async () => {
    await seedPost();
    const writer = await fixture.pool.connect();
    const remover = await fixture.pool.connect();
    try {
      await writer.query("BEGIN");
      await writer.query(
        `insert into circles_app."contentTakedowns" ("targetType","targetId",reason) values ('post',700,'concurrent hold')`,
      );
      const pid = (
        await remover.query("select pg_backend_pid() as pid limit 1")
      ).rows[0].pid;
      const removal = remover
        .query("delete from circles_app.circles where id=50")
        .then(
          () => null,
          (error: { code: string }) => error,
        );
      await vi.waitFor(
        async () => {
          const blocked = await q(
            "select cardinality(pg_blocking_pids($1)) > 0 as blocked limit 1",
            [pid],
          );
          expect(blocked.rows[0].blocked).toBe(true);
        },
        { timeout: 2_000 },
      );
      await writer.query("COMMIT");
      expect(await removal).toMatchObject({ code: "23514" });
      expect(await count("circles_app.posts", "id=700")).toBe(1);
    } finally {
      await writer.query("ROLLBACK");
      writer.release();
      remover.release();
    }
  });
  it("rejects a new dangling hold when circle deletion wins the parent lock", async () => {
    await seedPost();
    const remover = await fixture.pool.connect();
    const writer = await fixture.pool.connect();
    try {
      await remover.query("BEGIN");
      await remover.query("delete from circles_app.circles where id=50");
      const pid = (await writer.query("select pg_backend_pid() as pid limit 1"))
        .rows[0].pid;
      const insertion = writer
        .query(
          `insert into circles_app."contentTakedowns" ("targetType","targetId",reason) values ('post',700,'too late')`,
        )
        .then(
          () => null,
          (error: { code: string }) => error,
        );
      await vi.waitFor(
        async () => {
          const blocked = await q(
            "select cardinality(pg_blocking_pids($1)) > 0 as blocked limit 1",
            [pid],
          );
          expect(blocked.rows[0].blocked).toBe(true);
        },
        { timeout: 2_000 },
      );
      await remover.query("COMMIT");
      expect(await insertion).toMatchObject({ code: "23503" });
      expect(await count('circles_app."contentTakedowns"')).toBe(0);
    } finally {
      await remover.query("ROLLBACK");
      remover.release();
      writer.release();
    }
  });
  it("real HTTP account deletion ends another host's no-successor private stream and finalizes captured participants after commit", async () => {
    await seedLive();
    seam.sfu = true;
    const events: unknown[] = [];
    const off = subscribeRealtime(3, (event) => {
      events.push(event);
    });
    const app = express();
    app.use(
      "/trpc",
      createExpressMiddleware({
        router: accountRouter,
        createContext: ({ req, res }) => ({
          user: { id: 1, role: "user", openId: "synthetic-1" } as never,
          req,
          res,
        }),
      }),
    );
    const server = createServer(app);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    try {
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Missing HTTP fixture port");
      const client = createTRPCClient<typeof accountRouter>({
        links: [
          httpLink({
            url: `http://127.0.0.1:${address.port}/trpc`,
            transformer: superjson,
            fetch: (url, options) =>
              fetch(url, { ...options, signal: AbortSignal.timeout(10_000) }),
          }),
        ],
      });
      await expect(
        client.delete.mutate({
          confirm: "DELETE",
          confirmEmail: "owner@example.test",
        }),
      ).resolves.toMatchObject({ deleted: true, circlesDeleted: 1 });
      expect(await count("circles_app.users", "id=1")).toBe(0);
      expect(await count("circles_app.streams", "status='live'")).toBe(0);
      expect(
        await count("circles_app.streams", "id=70 and status='ended'"),
      ).toBe(1);
      expect([...new Set(seam.closed)].sort()).toEqual([70, 71]);
      expect(seam.targets).toContainEqual({
        room: "circles-live-70-g1",
        identity: null,
      });
      expect(
        await count('circles_app."liveCleanupJobs"', '"streamId"=70'),
      ).toBeGreaterThan(0);
      await vi.waitFor(() =>
        expect(events).toContainEqual({
          type: "live",
          streamId: 70,
          kind: "state",
        }),
      );
    } finally {
      off();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
  it("captures viewer-only departure without ending the remaining host", async () => {
    await seedLive();
    seam.sfu = true;
    await deleteAccount(3, { confirmEmail: "viewer@example.test" });
    expect(await count("circles_app.streams", "id=70 and status='live'")).toBe(
      1,
    );
    expect(await count('circles_app."liveViewers"', '"userId"=3')).toBe(0);
    expect(seam.removed).toEqual([{ streamId: 70, userId: 3 }]);
    expect(seam.targets).toContainEqual({
      room: "circles-live-70-g1",
      identity: "circles-viewer-70-3-9",
    });
    expect(seam.closed).toEqual([]);
  });
  it("commits exact viewer cleanup before account cascade when the provider is unavailable", async () => {
    await seedLive();
    await q('UPDATE circles_app.streams SET "hostGeneration"=7 WHERE id=70');
    await deleteAccount(3, { confirmEmail: "viewer@example.test" });
    expect(await count('circles_app."liveViewers"', '"userId"=3')).toBe(0);
    const result = await q(
      'SELECT room,identity,state FROM circles_app."liveCleanupJobs" WHERE "streamId"=70 ORDER BY id LIMIT 10',
    );
    expect(result.rows).toContainEqual({
      room: "circles-live-70-g7",
      identity: "circles-viewer-70-3-9",
      state: "pending",
    });
    expect(seam.targets).toEqual([]);
    expect(await count("circles_app.streams", "id=70 and status='live'")).toBe(
      1,
    );
  });
  it.each(["taken-down", "expired", "author-deleted"])(
    "deleting the shared Post retains %s Story metadata/object and serving remains hidden",
    async (state) => {
      await q(
        `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes,"claimedAt",space) values (2,$1,$2,'image/jpeg',100,now(),'adult')`,
        [KEY, MEDIA],
      );
      await seedPost(700, null);
      await q(
        `update circles_app.posts set media=$1,"mediaType"='photo' where id=700`,
        [MEDIA],
      );
      await seedStory(
        800,
        state === "expired" ? 2 : 0,
        state === "author-deleted",
      );
      await hold("story", 800);
      await deletePost(2, 700);
      expect(await count('circles_app."socialUploads"', `"userId"=2`)).toBe(1);
      expect(await count('circles_app."mediaDeletionJobs"')).toBe(0);
      expect(await hasStoryMediaAttachment(fixture.db, MEDIA)).toBe(true);
      expect(await loadActiveStoryMediaReferences(fixture.db, MEDIA)).toEqual({
        global: false,
        circleIds: [],
      });
      if (state === "taken-down") {
        await restoreContent(4, "story", 800, "reviewed");
        expect(await loadActiveStoryMediaReferences(fixture.db, MEDIA)).toEqual(
          { global: false, circleIds: [50] },
        );
        expect(await count('circles_app."socialUploads"')).toBe(1);
      }
    },
  );
  it("worker defers retained Story jobs and releases only after final legitimate owner purge", async () => {
    await q(
      `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes,space) values (2,$1,$2,'image/jpeg',100,'adult')`,
      [KEY, MEDIA],
    );
    await seedStory(800, 100);
    await hold("story", 800);
    await seedStory(801, 100, true);
    await hold("story", 801);
    await q(
      `insert into circles_app."mediaDeletionJobs" ("storageKey",reason,"nextAttemptAt") values ($1,'post_deleted',now()-interval '1 second')`,
      [KEY],
    );
    const removeObject = vi.fn(async () => true);
    const store = drizzleMediaDeletionStore(fixture.db);
    await drainMediaDeletionJobs({
      store,
      available: true,
      deleteObject: removeObject,
    });
    expect(removeObject).not.toHaveBeenCalled();
    expect(
      (await q(`select circles_stories.purge_expired_stories() n limit 1`))
        .rows[0].n,
    ).toBe(0);
    await q(
      `update circles_app."contentTakedowns" set "purgeAfter"=now()-interval '1 day' where "targetId"=800`,
    );
    expect(
      (await q(`select circles_stories.purge_expired_stories() n limit 1`))
        .rows[0].n,
    ).toBe(1);
    expect(await count('circles_app."socialUploads"')).toBe(1);
    await q(
      `update circles_app."contentTakedowns" set "purgeAfter"=now()-interval '1 day' where "targetId"=801`,
    );
    expect(
      (await q(`select circles_stories.purge_expired_stories() n limit 1`))
        .rows[0].n,
    ).toBe(1);
    expect(await count('circles_app."socialUploads"')).toBe(0);
    expect(await hasStoryMediaAttachment(fixture.db, MEDIA)).toBe(false);
    await q(
      `update circles_app."mediaDeletionJobs" set "nextAttemptAt"=now()-interval '1 second'`,
    );
    await drainMediaDeletionJobs({
      store,
      available: true,
      deleteObject: removeObject,
    });
    expect(removeObject).toHaveBeenCalledTimes(1);
    expect(
      await count('circles_app."contentTakedowns"', '"purgedAt" is not null'),
    ).toBe(2);
  });
  it("an open Story report retains expired media beyond a due hold until review ends", async () => {
    await seedStory(800, 100);
    await hold("story", 800, true);
    await q(
      `insert into circles_app."safetyReports" ("reporterId","targetType","targetId","subjectUserId",reason) values (3,'story',800,2,'open')`,
    );
    expect(
      (await q(`select circles_stories.purge_expired_stories() n limit 1`))
        .rows[0].n,
    ).toBe(0);
    await q(
      `update circles_app."safetyReports" set status='dismissed' where "targetId"=800`,
    );
    expect(
      (await q(`select circles_stories.purge_expired_stories() n limit 1`))
        .rows[0].n,
    ).toBe(1);
  });
  it("ban enforcement survives issuer deletion and schema grants remain narrow", async () => {
    await q(
      `insert into circles_app."circleBans" ("circleId","userId","bannedBy") values (50,3,4)`,
    );
    await deleteAccount(4, { confirmEmail: "admin@example.test" });
    expect(
      (
        await q(
          `select "userId","bannedBy" from circles_app."circleBans" limit 1`,
        )
      ).rows,
    ).toEqual([{ userId: 3, bannedBy: null }]);
    const grants = await q(`select
      has_function_privilege('circles_app_runtime','circles_app.circle_has_retained_evidence(integer)','execute') as runtime_check,
      has_function_privilege('anon','circles_app.circle_has_retained_evidence(integer)','execute') as anon_check,
      has_function_privilege('circles_app_runtime','circles_app.guard_circle_privacy_deletion()','execute') as runtime_guard,
      has_function_privilege('circles_app_runtime','circles_stories.purge_expired_stories(interval)','execute') as runtime_purge,
      has_table_privilege('circles_app_runtime','circles_app."circleMemberAudit"','update') as audit_update limit 1`);
    expect(grants.rows[0]).toEqual({
      runtime_check: true,
      anon_check: false,
      runtime_guard: false,
      runtime_purge: false,
      audit_update: false,
    });
  });
});
