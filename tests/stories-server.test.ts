import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";
import { circles, memberships, socialUploads, users } from "../drizzle/schema";
import { socialUploadReservations } from "../drizzle/media-upload-budget-schema";
import {
  stories,
  storiesInsertProjection,
  storyViews,
  storyViewsInsertProjection,
} from "../drizzle/stories-schema";
import type { CirclesDatabase } from "../server/db";
import type { TrpcContext } from "../server/_core/context";
import type { StoryCreateInput } from "../shared/stories";

const facade = vi.hoisted(() => ({
  getDb: vi.fn(),
  budgetReady: vi.fn(),
  claim: vi.fn(),
  platformSize: vi.fn(),
  authenticate: vi.fn(),
}));
vi.mock("../server/db", () => ({ getDb: facade.getDb }));
// Teen/Adult separation is covered against real PostgreSQL in tests/phase1-*.test.ts; this fake-db
// suite is about stories locking and lifecycle, so it uses the permissive stand-ins.
vi.mock("../server/age-space", () => import("./helpers/age-space-test-double"));
vi.mock("../server/age-gate", () => import("./helpers/age-gate-test-double"));
vi.mock("../server/media-upload-budget", () => ({
  isMediaUploadBudgetReady: facade.budgetReady,
}));
vi.mock("../server/social-service", () => ({
  claimMediaOwnership: facade.claim,
}));
vi.mock("../server/platform-settings", () => ({
  assertPlatformUploadSize: facade.platformSize,
}));
vi.mock("../server/_core/sdk", () => ({
  SDKServer: class {
    verifySession = facade.authenticate;
  },
}));
const {
  createStory,
  deleteStory,
  getStoriesAuthor,
  getStoriesRail,
  storyPublicationPayloadHash,
  watchStory,
} = await import("../server/stories-service");
const {
  storiesRouter,
  storyCreateInput,
  storiesRailInput,
  storiesAuthorInput,
  storyWriteInput,
} = await import("../server/stories-router");
const { getStoriesStatus, isStoriesReady, STORIES_READINESS_SQL } =
  await import("../server/stories-readiness");

const NOW = "2026-11-13T09:00:00.123456Z";
const EXPIRES = "2026-11-14T09:00:00.123456Z";
const MEDIA_KEY =
  "social-encrypted/1/11111111-1111-4111-8111-111111111111.jpg.enc";
const MEDIA = `/media/${MEDIA_KEY}`;
function draft(overrides: Partial<StoryCreateInput> = {}): StoryCreateInput {
  return {
    viewerScope: 1,
    operationId: randomUUID(),
    text: "A story",
    mediaType: "text",
    ...overrides,
  };
}
function context(actor: number | null): TrpcContext {
  const now = new Date(NOW);
  return {
    req: {
      headers: { authorization: "Bearer synthetic-session" },
    } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
    user:
      actor === null
        ? null
        : {
            id: actor,
            openId: `synthetic-${actor}`,
            name: null,
            email: null,
            loginMethod: null,
            role: "user",
            createdAt: now,
            updatedAt: now,
            operatorVerified: false,
            lastSignedIn: now,
          },
  };
}

type FixtureOptions = {
  ready?: boolean;
  role?: string | null;
  circleId?: number | null;
  authorId?: number;
  active?: boolean;
  recent?: number;
  upload?: boolean;
  uploadOwner?: number;
  mime?: string;
  ledgerState?: string;
  /** Author visibility for the age-space stand-in; defaults to visible. */
  authorVisible?: boolean;
  onCircleLock?: () => void;
  rail?: {
    authorId: number;
    count: number;
    watchedCount: number;
    latestAt: string;
  }[];
};
/** SQL contracts are captured; this fixture never opens a socket or obtains a database credential. */
function fixture(options: FixtureOptions = {}) {
  let ready = options.ready ?? true;
  let role = options.role ?? null;
  let active = options.active ?? true;
  let watched = false;
  let deleted = false;
  let stored: {
    id: number;
    payloadHash: string;
    deletedAt: Date | null;
    expiresAt: string;
  } | null = null;
  const circleId = options.circleId ?? null;
  const authorId = options.authorId ?? 1;
  const trace: string[] = [];
  const queries: { sql: string; params: unknown[] }[] = [];
  const limits: number[] = [];
  const values: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  const dialect = new PgDialect();
  const compiled = (input: SQL) => dialect.sqlToQuery(input);
  const allowed = () =>
    circleId === null || ["owner", "moderator", "member"].includes(role ?? "");
  const item = () => ({
    id: 31,
    authorId,
    circleId,
    text: "A story",
    media: null,
    mediaType: "text",
    createdAt: NOW,
    expiresAt: EXPIRES,
    watched,
  });
  const select = vi.fn((selection: Record<string, unknown>) => {
    let table: unknown;
    let condition: SQL | undefined;
    const rows = (): Record<string, unknown>[] => {
      if (condition) queries.push(compiled(condition));
      const fields = Object.keys(selection);
      if (table === circles) {
        if (
          condition &&
          compiled(condition).sql.includes("EXISTS") &&
          !allowed()
        )
          return [];
        return [{ id: circleId ?? 11 }];
      }
      if (table === memberships) return role ? [{ role }] : [];
      if (table === users) {
        if (fields.includes("userName"))
          return [
            {
              id: authorId,
              userName: "  Historic author  ",
              profileName: null,
              handle: null,
              avatar: null,
              // The age-space stand-in is permissive, so the author is always visible here.
              // Real Teen/Adult separation is covered against PostgreSQL in tests/phase1-*.
              visible: options.authorVisible ?? true,
            },
          ];
        return [{ id: condition ? compiled(condition).params[0] : 1 }];
      }
      if (table === stories) {
        if (fields.includes("payloadHash")) return stored ? [stored] : [];
        if (fields.includes("text"))
          return active && !deleted && allowed() ? [item()] : [];
        if (fields.length === 1 && fields[0] === "circleId")
          return [{ circleId }];
        if (fields.includes("deletedAt")) {
          const actor = condition
            ? compiled(condition).params.at(-1)
            : authorId;
          return actor === authorId
            ? [{ id: 31, deletedAt: deleted ? new Date(NOW) : null }]
            : [];
        }
        if (
          condition &&
          compiled(condition).sql.includes("interval '24 hours'")
        ) {
          return Array.from({ length: options.recent ?? 0 }, (_, index) => ({
            id: index + 1,
          }));
        }
        return active && !deleted && allowed() ? [{ id: 31 }] : [];
      }
      if (table === storyViews) return watched ? [{ storyId: 31 }] : [];
      if (table === socialUploads)
        return options.upload
          ? [
              {
                id: 9,
                userId: options.uploadOwner ?? 1,
                storageKey: MEDIA_KEY,
                url: MEDIA,
                mimeType: options.mime ?? "image/jpeg",
                bytes: 100,
              },
            ]
          : [];
      if (table === socialUploadReservations)
        return [
          {
            userId: 1,
            storageKey: MEDIA_KEY,
            url: MEDIA,
            state: options.ledgerState ?? "recorded",
            metadataRecordedAt: new Date(NOW),
          },
        ];
      throw new Error("Unexpected fixture select");
    };
    const query = {
      from: (next: unknown) => {
        table = next;
        return query;
      },
      leftJoin: () => query,
      where: (next: SQL) => {
        condition = next;
        return query;
      },
      orderBy: () => query,
      limit: (n: number) => {
        limits.push(n);
        return query;
      },
      for: async (mode: string) => {
        trace.push(`${getTableConfig(table as typeof stories).name}:${mode}`);
        if (table === circles) options.onCircleLock?.();
        return rows();
      },
      then: (
        resolve: (value: Record<string, unknown>[]) => unknown,
        reject: (error: unknown) => unknown,
      ) => Promise.resolve().then(rows).then(resolve, reject),
    };
    return query;
  });
  const execute = vi.fn(async (statement: SQL) => {
    const q = compiled(statement);
    queries.push(q);
    if (q.sql.includes("expected_columns")) return { rows: [{ ready }] };
    if (q.sql.includes('AS "serverTime"'))
      return { rows: [{ serverTime: NOW }] };
    if (q.sql.includes("WITH grouped"))
      return {
        rows:
          active && !deleted && allowed()
            ? (options.rail ?? [
                {
                  authorId,
                  count: 1,
                  watchedCount: watched ? 1 : 0,
                  latestAt: NOW,
                },
              ])
            : [],
      };
    if (q.sql.includes("INSERT INTO")) {
      trace.push("watch:insert");
      if (!active || deleted || !allowed() || watched) return { rows: [] };
      watched = true;
      return { rows: [{ storyId: 31 }] };
    }
    throw new Error("Unexpected fixture execute");
  });
  const insert = vi.fn(() => ({
    values: (next: Record<string, unknown>) => ({
      returning: async () => {
        trace.push("story:insert");
        values.push(next);
        stored = {
          id: 31,
          payloadHash: String(next.payloadHash),
          deletedAt: null,
          expiresAt: EXPIRES,
        };
        return [{ id: 31, expiresAt: EXPIRES }];
      },
    }),
  }));
  const update = vi.fn(() => ({
    set: (next: Record<string, unknown>) => ({
      where: async (where: SQL) => {
        trace.push("story:update");
        updates.push(next);
        queries.push(compiled(where));
        deleted = true;
        if (stored) stored.deletedAt = new Date(NOW);
      },
    }),
  }));
  let queue = Promise.resolve();
  const database = {
    select,
    execute,
    insert,
    update,
    transaction: <T>(callback: (db: unknown) => Promise<T>) => {
      const task = queue.then(() => callback(database));
      queue = task.then(
        () => undefined,
        () => undefined,
      );
      return task;
    },
  };
  return {
    database: database as unknown as CirclesDatabase,
    trace,
    queries,
    limits,
    values,
    updates,
    insert,
    update,
    execute,
    setRole: (next: string | null) => {
      role = next;
    },
    setActive: (next: boolean) => {
      active = next;
    },
    setReady: (next: boolean) => {
      ready = next;
    },
    setStored: (next: typeof stored) => {
      stored = next;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  facade.getDb.mockResolvedValue(null);
  facade.budgetReady.mockResolvedValue(true);
  facade.claim.mockResolvedValue(undefined);
  facade.platformSize.mockResolvedValue(undefined);
  facade.authenticate.mockResolvedValue({ openId: "synthetic-1", userId: 1 });
});

describe("Stories strict inputs and actor authority", () => {
  it("enforces required viewer affinity and rejects injected actor/time fields", async () => {
    const input = draft();
    for (const injected of [
      "authorId",
      "viewerId",
      "createdAt",
      "expiresAt",
      "deletedAt",
      "id",
    ]) {
      expect(
        storyCreateInput.safeParse({ ...input, [injected]: 42 }).success,
      ).toBe(false);
    }
    expect(
      storyWriteInput.safeParse({ viewerScope: 1, storyId: 31, authorId: 1 })
        .success,
    ).toBe(false);
    expect(
      storiesAuthorInput.safeParse({ viewerScope: 1, authorId: 2, userId: 9 })
        .success,
    ).toBe(false);
    await expect(createStory(2, input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      getStoriesRail(null, { viewerScope: 1 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(facade.getDb).not.toHaveBeenCalled();
  });
  it("requires SDK context auth for protected procedures and checks mismatch before service access", async () => {
    const guest = storiesRouter.createCaller(context(null));
    await expect(guest.create(draft())).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      guest.author({ viewerScope: 1, authorId: 1 }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      guest.watch({ viewerScope: 1, storyId: 31 }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      guest.delete({ viewerScope: 1, storyId: 31 }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      storiesRouter.createCaller(context(2)).create(draft()),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(facade.getDb).not.toHaveBeenCalled();
  });
  it("uses code points, trims captions, rejects blank text, NUL and noncanonical/starter media", () => {
    expect(storyCreateInput.parse(draft({ text: "  Hello  " })).text).toBe(
      "Hello",
    );
    expect(
      storyCreateInput.safeParse(draft({ text: "😀".repeat(2000) })).success,
    ).toBe(true);
    for (const input of [
      draft({ text: "😀".repeat(2001) }),
      draft({ text: "  " }),
      draft({ text: "a\u0000b" }),
      draft({ media: MEDIA }),
      draft({ mediaType: "photo" }),
      draft({ mediaType: "photo", media: `${MEDIA}?x=1` }),
      draft({ mediaType: "photo", media: "https://example.test/image.jpg" }),
      draft({ operationId: "not-an-operation" }),
      draft({ circleId: 2147483648 }),
    ]) {
      expect(storyCreateInput.safeParse(input).success).toBe(false);
    }
    expect(
      storyCreateInput.safeParse(
        draft({ mediaType: "photo", media: MEDIA, text: " " }),
      ).success,
    ).toBe(true);
    expect(storiesRailInput.parse({}).limit).toBe(30);
    expect(storiesRailInput.safeParse({ limit: 51 }).success).toBe(false);
    expect(
      storiesRailInput.safeParse({
        cursor: { latestAt: NOW, authorId: 1, actor: 9 },
      }).success,
    ).toBe(false);
  });
  it("rechecks the actual request session after authority locks and before writes", async () => {
    const f = fixture();
    facade.getDb.mockResolvedValue(f.database);
    facade.authenticate.mockImplementation(async () => {
      f.trace.push("session:recheck");
      return { openId: "synthetic-1", userId: 1 };
    });
    await storiesRouter.createCaller(context(1)).create(draft());
    expect(facade.authenticate).toHaveBeenCalledWith("synthetic-session");
    expect(f.trace.indexOf("users:update")).toBeLessThan(
      f.trace.indexOf("session:recheck"),
    );
    expect(f.trace.indexOf("session:recheck")).toBeLessThan(
      f.trace.indexOf("story:insert"),
    );
    const denied = fixture();
    facade.getDb.mockResolvedValue(denied.database);
    facade.authenticate.mockResolvedValue({ openId: "synthetic-1", userId: 2 });
    await expect(
      storiesRouter.createCaller(context(1)).create(draft()),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(denied.insert).not.toHaveBeenCalled();
    facade.authenticate.mockResolvedValue(null);
    await expect(
      storiesRouter.createCaller(context(1)).create(draft()),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(denied.insert).not.toHaveBeenCalled();
  });
});

describe("Stories optional readiness and read-only projections", () => {
  it("is catalog-only, bounded, exact, and does not cache a false result", async () => {
    const f = fixture({ ready: false });
    facade.getDb.mockResolvedValue(f.database);
    await expect(getStoriesStatus()).resolves.toEqual({ ready: false });
    f.setReady(true);
    await expect(isStoriesReady(f.database)).resolves.toBe(true);
    expect(STORIES_READINESS_SQL).toContain("LIMIT 1");
    expect(STORIES_READINESS_SQL).toContain("has_column_privilege");
    expect(STORIES_READINESS_SQL).toContain(
      "pg_get_expr(c.conbin,c.conrelid) IS DISTINCT FROM e.expr",
    );
    expect(STORIES_READINESS_SQL).not.toMatch(/FROM\s+circles_stories\./i);
    const broken = {
      execute: vi.fn().mockRejectedValue(new Error("private diagnostic")),
    } as unknown as CirclesDatabase;
    facade.getDb.mockResolvedValue(broken);
    await expect(getStoriesStatus()).resolves.toEqual({ ready: false });
    await expect(isStoriesReady(broken)).rejects.toThrow("private diagnostic");
  });
  it("returns no guest content and does not initialize any profile or watched state", async () => {
    const f = fixture();
    facade.getDb.mockResolvedValue(f.database);
    await expect(
      getStoriesRail(null, { viewerScope: null }),
    ).resolves.toMatchObject({
      viewerId: null,
      ready: true,
      groups: [],
      serverTime: NOW,
    });
    await expect(
      getStoriesAuthor(1, { viewerScope: 1, authorId: 1 }),
    ).resolves.toMatchObject({
      author: {
        id: 1,
        name: "Historic author",
        handle: "member-1",
        avatar: null,
      },
      items: [{ watched: false }],
    });
    expect(f.insert).not.toHaveBeenCalled();
    expect(f.update).not.toHaveBeenCalled();
    expect(facade.claim).not.toHaveBeenCalled();
    expect(f.limits.every((n) => Number.isInteger(n) && n > 0 && n <= 30)).toBe(
      true,
    );

    // Privacy: an author the viewer may not see is not distinguishable from a missing one.
    // The private provider name must never reach a payload the viewer is not entitled to.
    const hidden = fixture({ authorVisible: false });
    facade.getDb.mockResolvedValue(hidden.database);
    await expect(
      getStoriesAuthor(1, { viewerScope: 1, authorId: 1 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const unavailable = fixture({ ready: false });
    facade.getDb.mockResolvedValue(unavailable.database);
    await expect(getStoriesRail(1)).resolves.toMatchObject({
      ready: false,
      groups: [],
    });
    await expect(createStory(1, draft())).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    expect(unavailable.insert).not.toHaveBeenCalled();
  });
  it("does not expose public circle stories to pending/nonmembers and rechecks revocation under SHARE", async () => {
    for (const role of [null, "pending"]) {
      const f = fixture({ circleId: 11, role });
      facade.getDb.mockResolvedValue(f.database);
      expect(
        (await getStoriesAuthor(1, { viewerScope: 1, authorId: 1 })).items,
      ).toEqual([]);
      expect((await getStoriesRail(1)).groups).toEqual([]);
    }
    let f: ReturnType<typeof fixture>;
    f = fixture({
      circleId: 11,
      role: "member",
      onCircleLock: () => f.setRole(null),
    });
    facade.getDb.mockResolvedValue(f.database);
    expect(
      (await getStoriesAuthor(1, { viewerScope: 1, authorId: 1 })).items,
    ).toEqual([]);
    expect(f.trace).toContain("circles:share");
    expect(
      f.queries.some((q) => q.sql.includes('"stories"."circleId" in')),
    ).toBe(false);
  });
  it("keeps microsecond keyset timestamps and groups watched counts without marking reads", async () => {
    const rows = [
      { authorId: 3, count: 2, watchedCount: 1, latestAt: NOW },
      { authorId: 2, count: 1, watchedCount: 1, latestAt: NOW },
      { authorId: 1, count: 1, watchedCount: 0, latestAt: NOW },
    ];
    const f = fixture({ rail: rows });
    facade.getDb.mockResolvedValue(f.database);
    const page = await getStoriesRail(1, {
      limit: 2,
      cursor: { latestAt: NOW, authorId: 4 },
    });
    expect(page.nextCursor).toEqual({ latestAt: NOW, authorId: 2 });
    expect(page.groups[0]).toMatchObject({
      count: 2,
      watchedCount: 1,
      hasUnwatched: true,
    });
    const aggregate = f.queries.find((q) => q.sql.includes("WITH grouped"));
    expect(aggregate?.params).toContain(NOW);
    expect(aggregate?.sql).toContain("latest_at DESC, author_id DESC LIMIT");
    expect(f.insert).not.toHaveBeenCalled();
  });
});

describe("Stories publication and uploads", () => {
  it("serializes retries, owns publication time in SQL and leaves feed/profile rows untouched", async () => {
    const f = fixture();
    facade.getDb.mockResolvedValue(f.database);
    const input = draft();
    const [one, two] = await Promise.all([
      createStory(1, input),
      createStory(1, input),
    ]);
    expect(one).toEqual(two);
    expect(one.expiresAt).toBe(EXPIRES);
    expect(f.values).toHaveLength(1);
    expect(f.values[0]).toEqual({
      authorId: 1,
      circleId: null,
      operationId: input.operationId,
      payloadHash: storyPublicationPayloadHash(input),
      text: "A story",
      media: null,
      mediaType: "text",
      space: "adult",
    });
    expect(f.values[0]).not.toHaveProperty("createdAt");
    expect(f.values[0]).not.toHaveProperty("expiresAt");
    expect(f.trace[0]).toBe("users:update");
    await expect(
      createStory(1, { ...input, text: "changed" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("returns original identities for expiry/tombstones without consuming budget or recreating", async () => {
    const f = fixture({ recent: 30 });
    facade.getDb.mockResolvedValue(f.database);
    const input = draft();
    f.setStored({
      id: 88,
      payloadHash: storyPublicationPayloadHash(input),
      deletedAt: new Date(NOW),
      expiresAt: NOW,
    });
    await expect(createStory(1, input)).resolves.toEqual({
      viewerId: 1,
      storyId: 88,
      expiresAt: NOW,
    });
    expect(f.insert).not.toHaveBeenCalled();
    expect(facade.claim).not.toHaveBeenCalled();
  });
  it("caps all rolling publications including deleted rows and uses the database clock", async () => {
    const f = fixture({ recent: 30 });
    facade.getDb.mockResolvedValue(f.database);
    await expect(createStory(1, draft())).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    const query = f.queries.find((q) => q.sql.includes("interval '24 hours'"));
    expect(query?.sql).toContain("clock_timestamp()");
    expect(query?.sql).not.toContain('"deletedAt"');
    expect(f.insert).not.toHaveBeenCalled();
    expect(f.limits).toContain(30);
  });
  it("serializes circle admission before author/upload locks and denies revocation before publication", async () => {
    const f = fixture({ circleId: 11, role: "member", upload: true });
    facade.getDb.mockResolvedValue(f.database);
    await createStory(
      1,
      draft({ circleId: 11, mediaType: "photo", media: MEDIA }),
    );
    expect(f.trace.slice(0, 4)).toEqual([
      "circles:update",
      "users:update",
      "socialUploads:update",
      "socialUploadReservations:update",
    ]);
    expect(facade.platformSize).toHaveBeenCalledWith(f.database, 100);
    expect(facade.claim).toHaveBeenCalledWith(
      f.database,
      expect.objectContaining({ id: 9, mimeType: "image/jpeg" }),
    );
    let revoked: ReturnType<typeof fixture>;
    revoked = fixture({
      circleId: 11,
      role: "member",
      onCircleLock: () => revoked.setRole(null),
    });
    facade.getDb.mockResolvedValue(revoked.database);
    await expect(createStory(1, draft({ circleId: 11 }))).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
    expect(revoked.insert).not.toHaveBeenCalled();
  });
  it("rejects unknown, foreign, relabeled and expired/deleted uploads before any insert or claim", async () => {
    for (const options of [
      {},
      { upload: true, uploadOwner: 9 },
      { upload: true, mime: "video/mp4" },
      { upload: true, ledgerState: "expired" },
      { upload: true, ledgerState: "deleted" },
    ]) {
      const f = fixture(options);
      facade.getDb.mockResolvedValue(f.database);
      await expect(
        createStory(1, draft({ mediaType: "photo", media: MEDIA })),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(f.insert).not.toHaveBeenCalled();
    }
    expect(facade.claim).not.toHaveBeenCalled();
    const f = fixture({ upload: true });
    facade.getDb.mockResolvedValue(f.database);
    facade.budgetReady.mockResolvedValue(false);
    await expect(
      createStory(1, draft({ mediaType: "photo", media: MEDIA })),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(f.trace).not.toContain("socialUploadReservations:update");
  });
});

describe("Stories watched status and deletion", () => {
  it("records watched once through INSERT SELECT, preserving the first observation", async () => {
    const f = fixture({ circleId: 11, role: "member" });
    facade.getDb.mockResolvedValue(f.database);
    const beforeWrite = vi.fn(async () => {
      f.trace.push("session:recheck");
    });
    await watchStory(1, { viewerScope: 1, storyId: 31 }, beforeWrite);
    await watchStory(1, { viewerScope: 1, storyId: 31 }, beforeWrite);
    expect(beforeWrite).toHaveBeenCalledTimes(2);
    const write = f.queries.find((q) => q.sql.includes("INSERT INTO"));
    expect(write?.sql).toContain(
      'ON CONFLICT ("storyId", "viewerId") DO NOTHING',
    );
    expect(write?.sql).toContain("clock_timestamp()");
    expect(write?.sql).not.toContain('"watchedAt"');
    expect(f.trace.slice(0, 4)).toEqual([
      "circles:share",
      "stories:share",
      "session:recheck",
      "watch:insert",
    ]);
    expect(f.update).not.toHaveBeenCalled();
  });
  it("fails watched writes for expired/deleted or revoked circle content", async () => {
    const f = fixture({ active: false });
    facade.getDb.mockResolvedValue(f.database);
    await expect(
      watchStory(1, { viewerScope: 1, storyId: 31 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.queries.some((q) => q.sql.includes("INSERT INTO"))).toBe(false);
    let revoked: ReturnType<typeof fixture>;
    revoked = fixture({
      circleId: 11,
      role: "member",
      onCircleLock: () => revoked.setRole(null),
    });
    facade.getDb.mockResolvedValue(revoked.database);
    await expect(
      watchStory(1, { viewerScope: 1, storyId: 31 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("soft-deletes only the author, does not require continuing circle membership and is idempotent", async () => {
    const f = fixture({ circleId: 11, role: null });
    facade.getDb.mockResolvedValue(f.database);
    await expect(
      deleteStory(2, { viewerScope: 2, storyId: 31 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await deleteStory(1, { viewerScope: 1, storyId: 31 });
    await deleteStory(1, { viewerScope: 1, storyId: 31 });
    expect(f.updates).toHaveLength(1);
    expect(Object.keys(f.updates[0])).toEqual(["deletedAt"]);
    expect(f.trace).not.toContain("circles:update");
    expect(f.insert).not.toHaveBeenCalled();
  });
  it("makes callback failures abort create/watch/delete before the mutation", async () => {
    for (const action of [createStory, watchStory, deleteStory]) {
      const f = fixture();
      facade.getDb.mockResolvedValue(f.database);
      const beforeWrite = vi.fn().mockRejectedValue(new Error("revoked"));
      if (action === createStory)
        await expect(createStory(1, draft(), beforeWrite)).rejects.toThrow(
          "revoked",
        );
      else if (action === watchStory)
        await expect(
          watchStory(1, { viewerScope: 1, storyId: 31 }, beforeWrite),
        ).rejects.toThrow("revoked");
      else
        await expect(
          deleteStory(1, { viewerScope: 1, storyId: 31 }, beforeWrite),
        ).rejects.toThrow("revoked");
      expect(f.insert).not.toHaveBeenCalled();
      expect(f.update).not.toHaveBeenCalled();
      expect(f.trace).not.toContain("watch:insert");
    }
  });
});

describe("Stories exact physical model", () => {
  it("matches migration ordinals/defaults/index inventory and omits protected INSERT columns", () => {
    expect(
      getTableConfig(stories).columns.map((column) => column.name),
    ).toEqual([
      "id",
      "authorId",
      "circleId",
      "operationId",
      "payloadHash",
      "text",
      "media",
      "mediaType",
      "createdAt",
      "expiresAt",
      "deletedAt",
      "space",
    ]);
    expect(getTableConfig(stories).checks).toHaveLength(7);
    expect(getTableConfig(stories).indexes).toHaveLength(4);
    expect(getTableConfig(storyViews).indexes).toHaveLength(1);
    expect(
      getTableConfig(storiesInsertProjection()).columns.map(
        (column) => column.name,
      ),
    ).toEqual([
      "authorId",
      "circleId",
      "operationId",
      "payloadHash",
      "text",
      "media",
      "mediaType",
      "space",
    ]);
    expect(
      getTableConfig(storyViewsInsertProjection()).columns.map(
        (column) => column.name,
      ),
    ).toEqual(["storyId", "viewerId"]);
    const migration = readFileSync(
      new URL(
        "../operations/migrations/0033_circles_stories.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(migration).toContain('GRANT UPDATE ("deletedAt")');
    expect(migration).toContain("DEFAULT pg_catalog.statement_timestamp()");
    expect(migration).toContain(
      'CHECK ("expiresAt" = "createdAt" + interval \'24 hours\')',
    );
  });
});
