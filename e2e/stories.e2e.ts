import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import express from "express";
import {
  createExpressMiddleware,
  type CreateExpressContextOptions,
} from "@trpc/server/adapters/express";
import { createTRPCClient, httpLink } from "@trpc/client";
import superjson from "superjson";
import { SignJWT } from "jose";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  beforeAll,
  afterAll,
  beforeEach,
  describe,
  it,
  expect,
  vi,
} from "vitest";
import type { User } from "../drizzle/schema";
import type { TrpcContext } from "../server/_core/context";
import { databaseSchema, type CirclesDatabase } from "../server/db";
import { router } from "../server/_core/trpc";
import { storiesRouter } from "../server/stories-router";
import {
  createRuntimeRolePool,
  type RuntimeRolePool,
} from "../server/runtime-role-pool";
import { enqueueAuthorizedSocialMedia } from "../server/_core/storageProxy";
import { hasStoryMediaAttachment } from "../server/story-media-references";
import { isStoriesReady } from "../server/stories-readiness";
import { storyPublicationPayloadHash } from "../server/stories-service";
import {
  fingerprintApplicationSession,
  fingerprintSessionWatermark,
} from "../server/_core/application-sessions";

// Only connection/context facades are supplied by the fixture. SQL, router, service, HTTP and
// media authorization are production source. No production authentication or fixture switch.
const facade = vi.hoisted(() => ({ database: null as unknown }));
// Known non-secret signing material for this disposable test only. Never a deployed credential.
const signing = vi.hoisted(() => ({
  key: "synthetic-stories-fixture-only-not-a-deployed-credential",
  appId: "stories-isolated-fixture",
}));
vi.mock("../server/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/db")>()),
  getDb: () => Promise.resolve(facade.database),
}));
vi.mock("../server/_core/env", async (original) => ({
  ...(await original<typeof import("../server/_core/env")>()),
  ENV: {
    appId: signing.appId,
    cookieSecret: signing.key,
    databaseUrl: "",
    oAuthServerUrl: null,
    ownerOpenId: "",
    isProduction: false,
    forgeApiUrl: "",
    forgeApiKey: "",
  },
}));
const httpRouter = router({ stories: storiesRouter });
const TIMEOUT = 5_000;
let admin: Pool;
let rolePool: RuntimeRolePool;
let db: CirclesDatabase;
let server: Server | null = null;
let origin = "";
const users = new Map<number, User>();
const tokens = new Map<number, string>();
const sessionId = (actor: number) =>
  `stories-synthetic-session-00000000-${actor}`;
function context(opts: CreateExpressContextOptions): TrpcContext {
  const id = Number(opts.req.header("x-stories-fixture-user"));
  return { req: opts.req, res: opts.res, user: users.get(id) ?? null };
}
function client(actor: number | null, tokenOverride?: string) {
  return createTRPCClient<typeof httpRouter>({
    links: [
      httpLink({
        url: `${origin}/api/trpc`,
        transformer: superjson,
        headers:
          actor === null
            ? {}
            : {
                "x-stories-fixture-user": String(actor),
                Authorization: `Bearer ${tokenOverride ?? tokens.get(actor) ?? ""}`,
              },
        fetch: (url, init) =>
          fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) }),
      }),
    ],
  });
}
function draft(
  viewerScope: number,
  text = "A synthetic story",
  circleId?: number,
) {
  return {
    viewerScope,
    operationId: randomUUID(),
    text,
    mediaType: "text" as const,
    ...(circleId ? { circleId } : {}),
  };
}
async function publish(actor = 1, circleId?: number) {
  return client(actor).stories.create.mutate(
    draft(actor, "A synthetic story", circleId),
  );
}
const mediaKey =
  "social-encrypted/1/11111111-1111-4111-8111-111111111111.jpg.enc";
const mediaUrl = `/media/${mediaKey}`;
async function uploadFixture() {
  await admin.query(
    `INSERT INTO circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes)
    VALUES (1,$1,$2,'image/jpeg',100) ON CONFLICT ("storageKey") DO NOTHING`,
    [mediaKey, mediaUrl],
  );
  await admin.query(
    `INSERT INTO circles_media."socialUploadReservations"
    ("reservationId","userId","storageKey",url,"objectBytes",state,"putConfirmedAt","metadataRecordedAt")
    VALUES ('stories-synthetic-reservation',1,$1,$2,136,'recorded',statement_timestamp(),statement_timestamp())
    ON CONFLICT ("storageKey") DO UPDATE SET state='recorded',"metadataRecordedAt"=statement_timestamp()`,
    [mediaKey, mediaUrl],
  );
  await admin.query(`INSERT INTO circles_media."socialUploadBudgets" ("userId","reservedObjects","reservedBytes")
    VALUES (1,1,136) ON CONFLICT ("userId") DO NOTHING`);
}
async function expire(id: number) {
  await admin.query(
    `UPDATE circles_stories.stories SET "createdAt"=statement_timestamp()-interval '25 hours',
    "expiresAt"=statement_timestamp()-interval '1 hour' WHERE id=$1`,
    [id],
  );
}

beforeAll(async () => {
  const port = Number(process.env.CIRCLE_HOME_E2E_PG_PORT);
  const database = process.env.CIRCLE_HOME_E2E_DB ?? "";
  const token = process.env.CIRCLE_HOME_E2E_TOKEN ?? "";
  if (
    !Number.isSafeInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    [3000, 8081].includes(port) ||
    !/^circle_home_e2e_[a-f0-9]{24}$/.test(database) ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    throw new Error("Stories requires a runner-owned disposable fixture");
  }
  admin = new Pool({
    host: "127.0.0.1",
    port,
    database,
    user: "postgres",
    max: 3,
    connectionTimeoutMillis: TIMEOUT,
    query_timeout: TIMEOUT,
  });
  const guard = await admin.query(
    `SELECT current_database() AS db, inet_server_port() AS port,
    current_setting('server_version_num')::integer AS version FROM e2e_fixture.guard WHERE token=$1 LIMIT 1`,
    [token],
  );
  expect(guard.rows).toHaveLength(1);
  expect(guard.rows[0]).toMatchObject({ db: database, port });
  expect(guard.rows[0].version).toBeGreaterThanOrEqual(170000);
  expect(guard.rows[0].version).toBeLessThan(180000);
  const now = new Date();
  for (let id = 1; id <= 7; id++)
    users.set(id, {
      id,
      openId: `stories-fixture-${id}`,
      name: `Synthetic ${id}`,
      email: null,
      loginMethod: null,
      role: "user",
      createdAt: now,
      updatedAt: now,
      operatorVerified: false,
      lastSignedIn: now,
    });
  for (let id = 1; id <= 7; id++)
    tokens.set(
      id,
      await new SignJWT({
        openId: users.get(id)!.openId,
        appId: signing.appId,
        name: "Synthetic",
        userId: id,
      })
        .setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setJti(sessionId(id))
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(new TextEncoder().encode(signing.key)),
    );
  rolePool = createRuntimeRolePool({
    host: "127.0.0.1",
    port,
    database,
    user: "postgres",
    max: 6,
    connectionTimeoutMillis: TIMEOUT,
    query_timeout: TIMEOUT,
    statement_timeout: TIMEOUT,
    lock_timeout: TIMEOUT,
  });
  db = drizzle(rolePool, {
    schema: databaseSchema,
  }) as CirclesDatabase;
  facade.database = db;
  const app = express();
  app.use(express.json({ limit: "64kb" }));
  app.use(
    "/api/trpc",
    createExpressMiddleware({ router: httpRouter, createContext: context }),
  );
  server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string" || [3000, 8081].includes(addr.port))
    throw new Error("Listener is not isolated");
  origin = `http://127.0.0.1:${addr.port}`;
});
afterAll(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server?.close((error) => (error ? reject(error) : resolve())),
    );
  facade.database = null;
  if (rolePool) await rolePool.end();
  if (admin) await admin.end();
});
beforeEach(async () => {
  await admin.query(
    "TRUNCATE circles_stories.stories RESTART IDENTITY CASCADE",
  );
  // The hourly limiter survives story truncation; isolate only this suite's synthetic counters.
  await admin.query(
    `DELETE FROM circles_app."rateLimitBuckets" WHERE "bucketKey" LIKE 'story-create:%'`,
  );
  await admin.query('DELETE FROM circles_app."applicationSessions"');
  for (const actor of users.values())
    await admin.query(
      `INSERT INTO circles_app."applicationSessions"
    ("sessionFingerprint","userOpenId","appId","expiresAt","createdAt") VALUES ($1,$2,$3,statement_timestamp()+interval '1 hour',statement_timestamp())`,
      [
        fingerprintApplicationSession(sessionId(actor.id)),
        actor.openId,
        signing.appId,
      ],
    );
  await admin.query(`INSERT INTO circles_app.memberships ("circleId","userId",role) VALUES (12,3,'member')
    ON CONFLICT ("circleId","userId") DO UPDATE SET role='member'`);
  await admin.query(`INSERT INTO circles_app.memberships ("circleId","userId",role) VALUES (12,1,'owner')
    ON CONFLICT ("circleId","userId") DO UPDATE SET role='owner'`);
});

describe("Stories isolated HTTP and PG17", () => {
  it("rechecks signed persisted authority after context admission and rejects revoked/foreign sessions", async () => {
    const result = await publish();
    await admin.query(
      'UPDATE circles_app."applicationSessions" SET "revokedAt"=clock_timestamp() WHERE "sessionFingerprint"=$1',
      [fingerprintApplicationSession(sessionId(1))],
    );
    await expect(
      client(1).stories.create.mutate(draft(1)),
    ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
    await expect(
      client(1).stories.delete.mutate({
        viewerScope: 1,
        storyId: result.storyId,
      }),
    ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
    await expect(
      client(3, tokens.get(5)).stories.watch.mutate({
        viewerScope: 3,
        storyId: result.storyId,
      }),
    ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
    const row = await admin.query(
      "SELECT count(*)::integer AS n FROM circles_stories.story_views LIMIT 1",
    );
    expect(row.rows[0].n).toBe(0);
  });
  it("rejects an account-wide revocation watermark through the real transaction-bound store", async () => {
    await admin.query(
      `INSERT INTO circles_app."applicationSessions"
      ("sessionFingerprint","userOpenId","appId","createdAt","expiresAt","revokedAt") VALUES ($1,$2,$3,clock_timestamp(),clock_timestamp()+interval '1 hour',clock_timestamp())`,
      [
        fingerprintSessionWatermark({
          openId: users.get(1)!.openId,
          appId: signing.appId,
        }),
        users.get(1)!.openId,
        signing.appId,
      ],
    );
    await expect(publish()).rejects.toMatchObject({
      data: { code: "UNAUTHORIZED" },
    });
  });
  it("matches exact optional schema readiness and keeps guests content-free", async () => {
    expect(await isStoriesReady(db)).toBe(true);
    // Phase 1: no anonymous reads, so readiness is read by a signed-in viewer and a guest
    // gets no rail at all (not even an empty one).
    expect(await client(1).stories.status.query()).toEqual({ ready: true });
    await publish();
    await expect(client(null).stories.status.query()).rejects.toMatchObject({
      data: { code: "UNAUTHORIZED" },
    });
    await expect(
      client(null).stories.rail.query({ viewerScope: null }),
    ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
    await expect(
      client(null).stories.author.query({ viewerScope: 1, authorId: 1 }),
    ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
    await expect(
      client(null).stories.create.mutate(draft(1)),
    ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
  });
  it("owns timestamps, expires exactly 24 hours later and keeps Stories out of moments", async () => {
    const baseline = await admin.query(
      "SELECT count(*)::integer AS n FROM circles_app.posts LIMIT 1",
    );
    const created = await publish();
    const page = await client(3).stories.author.query({
      viewerScope: 3,
      authorId: 1,
    });
    expect(page.viewerId).toBe(3);
    expect(page.items).toHaveLength(1);
    expect(
      Date.parse(page.items[0].expiresAt) - Date.parse(page.items[0].createdAt),
    ).toBe(86_400_000);
    expect(created.expiresAt).toBe(page.items[0].expiresAt);
    expect(
      (
        await admin.query(
          "SELECT count(*)::integer AS n FROM circles_app.posts LIMIT 1",
        )
      ).rows,
    ).toEqual(baseline.rows);
  });
  it("stores first watched status idempotently for only the viewer who watched", async () => {
    const { storyId } = await publish();
    expect(
      (await client(3).stories.author.query({ viewerScope: 3, authorId: 1 }))
        .items[0].watched,
    ).toBe(false);
    await client(3).stories.watch.mutate({ viewerScope: 3, storyId });
    const before = await admin.query(
      'SELECT "watchedAt" FROM circles_stories.story_views WHERE "storyId"=$1 AND "viewerId"=3 LIMIT 1',
      [storyId],
    );
    await client(3).stories.watch.mutate({ viewerScope: 3, storyId });
    expect(
      (await client(3).stories.author.query({ viewerScope: 3, authorId: 1 }))
        .items[0].watched,
    ).toBe(true);
    expect(
      (await client(5).stories.author.query({ viewerScope: 5, authorId: 1 }))
        .items[0].watched,
    ).toBe(false);
    expect(
      (await client(3).stories.rail.query({ viewerScope: 3 })).groups[0],
    ).toMatchObject({ count: 1, watchedCount: 1, hasUnwatched: false });
    expect(
      (await client(5).stories.rail.query({ viewerScope: 5 })).groups[0]
        .hasUnwatched,
    ).toBe(true);
    expect(
      (
        await admin.query(
          'SELECT "watchedAt" FROM circles_stories.story_views WHERE "storyId"=$1 AND "viewerId"=3 LIMIT 1',
          [storyId],
        )
      ).rows,
    ).toEqual(before.rows);
  });
  it("rejects account-affinity mismatch and injected caller identity before data access", async () => {
    await expect(
      client(3).stories.rail.query({ viewerScope: 5 }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await expect(
      client(3).stories.create.mutate({ ...draft(5) }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    const invalid = { ...draft(3), authorId: 1 };
    await expect(
      client(3).stories.create.mutate(invalid),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
  });
  it("requires current approved circle membership even for public-circle stories", async () => {
    await publish(1, 11);
    await publish(1, 12);
    expect(
      (await client(3).stories.author.query({ viewerScope: 3, authorId: 1 }))
        .items,
    ).toHaveLength(2);
    for (const actor of [4, 5]) {
      const rail = await client(actor).stories.rail.query({
        viewerScope: actor,
      });
      expect(rail.groups).toHaveLength(0);
      await expect(
        client(actor).stories.create.mutate(draft(actor, "No admission", 11)),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    }
    await admin.query(
      'DELETE FROM circles_app.memberships WHERE "circleId"=12 AND "userId"=3',
    );
    expect(
      (await client(3).stories.author.query({ viewerScope: 3, authorId: 1 }))
        .items,
    ).toHaveLength(1);
  });
  it("filters expired/deleted stories from author, rail, watch and final media authorization", async () => {
    await uploadFixture();
    const result = await client(1).stories.create.mutate({
      ...draft(1),
      mediaType: "photo",
      media: mediaUrl,
    });
    expect(
      await enqueueAuthorizedSocialMedia(db, mediaKey, 3, () => true),
    ).toBe(true);
    expect(
      await enqueueAuthorizedSocialMedia(db, mediaKey, null, () => true),
    ).toBeNull();
    await expire(result.storyId);
    expect(
      (await client(3).stories.rail.query({ viewerScope: 3 })).groups,
    ).toEqual([]);
    await expect(
      client(3).stories.watch.mutate({
        viewerScope: 3,
        storyId: result.storyId,
      }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    expect(
      await enqueueAuthorizedSocialMedia(db, mediaKey, 3, () => true),
    ).toBeNull();
    expect(
      await enqueueAuthorizedSocialMedia(db, mediaKey, 1, () => true),
    ).toBe(true); // existing owner-upload policy
    expect(await hasStoryMediaAttachment(db, mediaUrl)).toBe(false); // expired story media is unattached so reclamation can release it
  });
  it("checks circle Story media through the final parent lock and membership recheck", async () => {
    await uploadFixture();
    await client(1).stories.create.mutate({
      ...draft(1, "Private photo", 12),
      mediaType: "photo",
      media: mediaUrl,
    });
    expect(
      await enqueueAuthorizedSocialMedia(db, mediaKey, 3, () => true),
    ).toBe(true);
    expect(
      await enqueueAuthorizedSocialMedia(db, mediaKey, 5, () => true),
    ).toBeNull();
    await admin.query(
      'DELETE FROM circles_app.memberships WHERE "circleId"=12 AND "userId"=3',
    );
    expect(
      await enqueueAuthorizedSocialMedia(db, mediaKey, 3, () => true),
    ).toBeNull();
  });
  it("deduplicates concurrent publication retries and rejects payload reuse without extending expiry", async () => {
    const input = draft(1);
    const c = client(1);
    const [a, b] = await Promise.all([
      c.stories.create.mutate(input),
      c.stories.create.mutate(input),
    ]);
    expect(a).toEqual(b);
    await expect(
      c.stories.create.mutate({ ...input, text: "Different" }),
    ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
    await expire(a.storyId);
    const retry = await c.stories.create.mutate(input);
    expect(retry.storyId).toBe(a.storyId);
    const count = await admin.query(
      "SELECT count(*)::integer AS n FROM circles_stories.stories LIMIT 1",
    );
    expect(count.rows[0].n).toBe(1);
  });
  it("soft-deletes only the author's own story and never recreates its retry identity", async () => {
    const input = draft(1);
    const result = await client(1).stories.create.mutate(input);
    await expect(
      client(3).stories.delete.mutate({
        viewerScope: 3,
        storyId: result.storyId,
      }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await client(1).stories.delete.mutate({
      viewerScope: 1,
      storyId: result.storyId,
    });
    await client(1).stories.delete.mutate({
      viewerScope: 1,
      storyId: result.storyId,
    });
    expect(
      (await client(3).stories.rail.query({ viewerScope: 3 })).groups,
    ).toEqual([]);
    expect((await client(1).stories.create.mutate(input)).storyId).toBe(
      result.storyId,
    );
  });
  it("reconciles an author-owned committed receipt after circle removal, without new publishing authority", async () => {
    const input = draft(1, "Committed response lost", 12);
    const original = await client(1).stories.create.mutate(input);
    await admin.query(
      'DELETE FROM circles_app.memberships WHERE "circleId"=12 AND "userId"=1',
    );
    expect(await client(1).stories.create.mutate(input)).toEqual(original);
    expect(
      (await client(1).stories.rail.query({ viewerScope: 1 })).groups,
    ).toEqual([]);
    await expect(
      client(1).stories.create.mutate(
        draft(1, "New publication forbidden", 12),
      ),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await client(1).stories.delete.mutate({
      viewerScope: 1,
      storyId: original.storyId,
    });
    expect(await client(1).stories.create.mutate(input)).toEqual(original);
    const rows = await admin.query(
      "SELECT count(*)::integer AS n FROM circles_stories.stories LIMIT 1",
    );
    expect(rows.rows[0].n).toBe(1);
  });
  it("recovers a same-operation receipt committed while waiting for a revoked circle parent", async () => {
    const input = draft(1, "Concurrent committed receipt", 12);
    const blocker = await admin.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query(
        "SELECT id FROM circles_app.circles WHERE id=12 LIMIT 1 FOR UPDATE",
      );
      const pending = client(1).stories.create.mutate(input);
      const deadline = Date.now() + 3000;
      let waiting = false;
      while (Date.now() < deadline) {
        const check =
          await admin.query(`SELECT count(*)::integer AS n FROM pg_catalog.pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%circles_app%circles%' LIMIT 1`);
        if (check.rows[0].n > 0) {
          waiting = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      const committed = await blocker.query(
        `INSERT INTO circles_stories.stories ("authorId","circleId","operationId","payloadHash",text,"mediaType")
        VALUES (1,12,$1,$2,$3,'text') RETURNING id`,
        [input.operationId, storyPublicationPayloadHash(input), input.text],
      );
      await blocker.query(
        'DELETE FROM circles_app.memberships WHERE "circleId"=12 AND "userId"=1',
      );
      await blocker.query("COMMIT");
      expect((await pending).storyId).toBe(committed.rows[0].id);
      expect(
        (await client(1).stories.rail.query({ viewerScope: 1 })).groups,
      ).toEqual([]);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
    }
  });
  it("validates astral caption bounds, empty content, media MIME/ownership and malformed input", async () => {
    await client(1).stories.create.mutate(draft(1, "😀".repeat(2000)));
    await expect(
      client(1).stories.create.mutate(draft(1, "😀".repeat(2001))),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    await expect(
      client(1).stories.create.mutate(draft(1, "  ")),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    await uploadFixture();
    await expect(
      client(3).stories.create.mutate({
        ...draft(3),
        mediaType: "photo",
        media: mediaUrl,
      }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    await expect(
      client(1).stories.create.mutate({
        ...draft(1),
        mediaType: "video",
        media: mediaUrl,
      }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    await expect(
      client(1).stories.create.mutate({
        ...draft(1),
        mediaType: "photo",
        media: "https://example.test/file.jpg",
      }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
  });
  it("caps an author's rolling 24-hour publications, including deleted tombstones", async () => {
    for (let i = 0; i < 30; i++)
      await client(1).stories.create.mutate(draft(1, `Story ${i}`));
    await expect(publish()).rejects.toMatchObject({
      data: { code: "TOO_MANY_REQUESTS" },
    });
    const page = await client(1).stories.author.query({
      viewerScope: 1,
      authorId: 1,
    });
    expect(page.items).toHaveLength(30);
    await client(1).stories.delete.mutate({
      viewerScope: 1,
      storyId: page.items[0].id,
    });
    await expect(publish()).rejects.toMatchObject({
      data: { code: "TOO_MANY_REQUESTS" },
    });
  });
  it("paginates distinct author groups without duplicate authors", async () => {
    for (const actor of [1, 2, 3, 5]) await publish(actor);
    const first = await client(7).stories.rail.query({
      viewerScope: 7,
      limit: 2,
    });
    expect(first.groups).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await client(7).stories.rail.query({
      viewerScope: 7,
      limit: 2,
      cursor: first.nextCursor!,
    });
    expect(second.groups).toHaveLength(2);
    expect(
      new Set([...first.groups, ...second.groups].map((g) => g.author.id)).size,
    ).toBe(4);
  });
  it("denies Data API roles and prevents runtime timestamp/content edits and physical deletes", async () => {
    const c = await publish();
    const conn = await rolePool.connect();
    try {
      await expect(
        conn.query(
          "UPDATE circles_stories.stories SET \"expiresAt\"=clock_timestamp()+interval '7 days' WHERE id=$1",
          [c.storyId],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        conn.query(
          "UPDATE circles_stories.stories SET text='altered' WHERE id=$1",
          [c.storyId],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        conn.query("DELETE FROM circles_stories.stories WHERE id=$1", [
          c.storyId,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        conn.query(
          'INSERT INTO circles_stories.story_views ("storyId","viewerId","watchedAt") VALUES ($1,3,clock_timestamp())',
          [c.storyId],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      conn.release();
    }
    for (const role of ["anon", "authenticated", "service_role"]) {
      const conn = await admin.connect();
      try {
        await conn.query(`SET ROLE ${role}`);
        await expect(
          conn.query("SELECT id FROM circles_stories.stories LIMIT 1"),
        ).rejects.toMatchObject({ code: "42501" });
      } finally {
        await conn.query("RESET ROLE");
        conn.release();
      }
    }
  });
  it("fails optional readiness on schema drift without weakening existing core health", async () => {
    await admin.query(
      "ALTER TABLE circles_stories.stories ADD COLUMN unexpected integer",
    );
    try {
      expect(await client(1).stories.status.query()).toEqual({
        ready: false,
      });
    } finally {
      await admin.query(
        "ALTER TABLE circles_stories.stories DROP COLUMN unexpected",
      );
    }
    expect(await isStoriesReady(db)).toBe(true);
  });
});
