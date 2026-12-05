import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";

// Phase 1.6: no people, post, circle, live or media read is available without a signed-in,
// age-checked account, and media follows the same Teen/Adult, block and suspension rules.
const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { socialRouter } = await import("../server/social-router");
const { liveRouter } = await import("../server/live-router");
const { circleHomeRouter } = await import("../server/circle-home-router");
const { confirmAge } = await import("../server/age-service");
const { isAuthorizedSocialMedia } =
  await import("../server/_core/storageProxy");
const { waitForApiReadiness } = await import(
  new URL("../scripts/recover-api.mjs", import.meta.url).href
);

const guest = { user: null, req: {} as never, res: {} as never };

function dobYearsAgo(years: number, now = new Date()): string {
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe("signed-in only reads (static)", () => {
  it("leaves only auth, platform status and health as public procedures", () => {
    const publicProcedures: string[] = [];
    const files = [
      ...readdirSync("server")
        .filter((name) => name.endsWith(".ts"))
        .map((name) => `server/${name}`),
      "server/_core/systemRouter.ts",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/^\s+(\w+): publicProcedure\b/gm)) {
        publicProcedures.push(`${file}:${match[1]}`);
      }
    }
    expect(publicProcedures.sort()).toEqual(
      [
        "server/_core/systemRouter.ts:health",
        "server/account-router.ts:erasureStatus",
        "server/account-router.ts:retryErasure",
        "server/social-router-invites.ts:previewInvite",
        "server/platform-router.ts:status",
        "server/routers.ts:logout",
        "server/routers.ts:me",
      ].sort(),
    );
  });

  it("shows signed-out visitors a sign-in screen except on sign-in and account links", () => {
    const gate = sourceWithDataHooks("components/age-gate.tsx");
    expect(gate).toContain(
      'authState === "guest" && !isSignedOutRoute(pathname)',
    );
    expect(gate).toContain('pathname.startsWith("/oauth")');
    expect(gate).toContain('pathname.startsWith("/account")');
  });
});

describe("anonymous callers", () => {
  beforeEach(() => {
    seam.db = new Proxy(
      {},
      {
        get() {
          throw new Error("an anonymous read must not reach the database");
        },
      },
    );
  });

  it.each([
    ["feedPage", { filter: "for-you" }],
    ["circles", {}],
    ["circlesPage", {}],
    ["circle", { id: 1 }],
    ["profilesPage", {}],
    ["profile", { id: 1 }],
    ["membersPage", { circleId: 1 }],
    ["commentsPage", { postId: 1 }],
  ])("social.%s is refused", async (name, input) => {
    const caller = socialRouter.createCaller(guest) as unknown as Record<
      string,
      (value: unknown) => Promise<unknown>
    >;
    await expect(caller[name]!(input)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("live.list and circleHome.get are refused", async () => {
    await expect(liveRouter.createCaller(guest).list()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      circleHomeRouter.createCaller(guest).get({ circleId: 1 }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("API recovery readiness probe", () => {
  const respond = (status: number, body: unknown) =>
    (async () =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
      })) as typeof fetch;

  it("accepts the API's own tRPC UNAUTHORIZED answer", async () => {
    await expect(
      waitForApiReadiness({
        apiBaseUrl: "http://127.0.0.1:3000",
        fetchImpl: respond(401, { error: { data: { code: "UNAUTHORIZED" } } }),
        sleep: async () => {},
      }),
    ).resolves.toEqual({ ok: true, attempts: 1 });
  });

  it("does not accept a bare proxy 401", async () => {
    await expect(
      waitForApiReadiness({
        apiBaseUrl: "http://127.0.0.1:3000",
        fetchImpl: respond(401, "Unauthorized"),
        sleep: async () => {},
      }),
    ).resolves.toEqual({ ok: false, attempts: 3 });
  });
});

describe.skipIf(!hasSafetyPostgres)(
  "Media proxy authorization against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    // 1 teen owner, 2 teen viewer, 3 adult viewer, 4 teen without age record, 5 suspended teen.
    const TEEN_OWNER = 1;
    const TEEN_VIEWER = 2;
    const ADULT = 3;
    const NO_AGE = 4;
    const SUSPENDED_TEEN = 5;
    const key = (n: number) =>
      `social-encrypted/${TEEN_OWNER}/0000000${n}-0000-4000-8000-000000000000.jpg.enc`;

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      seam.db = fixture.db;
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,6) i`,
      );
      await confirmAge(TEEN_OWNER, dobYearsAgo(16));
      await confirmAge(TEEN_VIEWER, dobYearsAgo(17));
      await confirmAge(ADULT, dobYearsAgo(30));
      await confirmAge(SUSPENDED_TEEN, dobYearsAgo(17));
      await fixture.pool.query(
        `insert into circles_app."accountSuspensions" ("userId",reason) values (${SUSPENDED_TEEN},'synthetic')`,
      );
      for (const n of [1, 2]) {
        await fixture.pool.query(
          `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes,"claimedAt") values ($1,$2,$3,'image/jpeg',10,now())`,
          [TEEN_OWNER, key(n), `/media/${key(n)}`],
        );
      }
      // Avatar (public discovery reference) and a global post photo.
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) values ($1,'Teen','teen1','',$2)`,
        [TEEN_OWNER, `/media/${key(1)}`],
      );
      await fixture.pool.query(
        `insert into circles_app.posts (id,"authorId",text,media,"mediaType") values (300,$1,'photo',$2,'photo')`,
        [TEEN_OWNER, `/media/${key(2)}`],
      );
      // A third upload referenced only by a live global story from the teen owner.
      await fixture.pool.query(
        `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes,"claimedAt") values ($1,$2,$3,'image/jpeg',10,now())`,
        [TEEN_OWNER, key(3), `/media/${key(3)}`],
      );
      await fixture.pool.query(
        `insert into circles_stories.stories ("authorId","operationId","payloadHash",text,"mediaType",media)
         values ($1,'00000000-0000-4000-8000-000000000400','0'||repeat('0',63),'story','photo',$2)`,
        [TEEN_OWNER, `/media/${key(3)}`],
      );
    });

    const allowed = async (n: number, viewer: number | null) =>
      (await isAuthorizedSocialMedia(fixture.db as never, key(n), viewer)) !==
      null;

    it("never serves media to signed-out requests", async () => {
      expect(await allowed(1, null)).toBe(false);
      expect(await allowed(2, null)).toBe(false);
    });

    it("serves media whose stored creation space is teen only inside Teen Space", async () => {
      await fixture.pool.query(
        `update circles_app."socialUploads" set space = 'teen'`,
      );
      expect(await allowed(2, TEEN_VIEWER)).toBe(true);
      expect(await allowed(2, TEEN_OWNER)).toBe(true);
      expect(await allowed(2, ADULT)).toBe(false);
    });

    it("serves a teen's public media only inside Teen Space", async () => {
      expect(await allowed(1, TEEN_VIEWER)).toBe(true);
      expect(await allowed(2, TEEN_VIEWER)).toBe(true);
      expect(await allowed(1, ADULT)).toBe(false);
      expect(await allowed(2, ADULT)).toBe(false);
      expect(await allowed(1, NO_AGE)).toBe(false);
      expect(await allowed(1, SUSPENDED_TEEN)).toBe(false);
      // The uploader always sees their own file.
      expect(await allowed(1, TEEN_OWNER)).toBe(true);
    });

    it("serves story media only to viewers who can see the author", async () => {
      // Same teen, same key shape as the public cases above, but referenced by a
      // global story rather than an avatar or post. This pins the outer gate in
      // withAuthorizedSocialMedia: media is denied whenever the uploader is not
      // visible to the viewer (age space, blocks, suspension) regardless of which
      // reference kind would otherwise authorize it. The story feed applies the
      // same predicate via visibleStoryPredicate, so the two must agree.
      expect(await allowed(3, TEEN_VIEWER)).toBe(true);
      expect(await allowed(3, ADULT)).toBe(false);
      expect(await allowed(3, NO_AGE)).toBe(false);
      expect(await allowed(3, TEEN_OWNER)).toBe(true);
    });

    it("stops serving story media once the story is deleted", async () => {
      await fixture.pool.query(
        `update circles_stories.stories set "deletedAt" = now()
         where "operationId" = '00000000-0000-4000-8000-000000000400'`,
      );
      expect(await allowed(3, TEEN_VIEWER)).toBe(false);
    });

    it("hides media between people who blocked each other", async () => {
      await fixture.pool.query(
        `insert into circles_app."userBlocks" ("blockerId","blockedId") values (${TEEN_OWNER},${TEEN_VIEWER})`,
      );
      expect(await allowed(1, TEEN_VIEWER)).toBe(false);
      expect(await allowed(2, TEEN_VIEWER)).toBe(false);
    });

    it("stops serving the media of a taken-down post", async () => {
      await fixture.pool.query(
        `insert into circles_app."contentTakedowns" ("targetType","targetId",reason) values ('post',300,'synthetic')`,
      );
      expect(await allowed(2, TEEN_VIEWER)).toBe(false);
    });

    it("hides media of a suspended uploader", async () => {
      await fixture.pool.query(
        `insert into circles_app."accountSuspensions" ("userId",reason) values (${TEEN_OWNER},'synthetic')`,
      );
      expect(await allowed(1, TEEN_VIEWER)).toBe(false);
    });
  },
);
