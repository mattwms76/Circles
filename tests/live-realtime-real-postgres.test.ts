import {
  afterAll,
  afterEach,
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

const { confirmAge } = await import("../server/age-service");
const { resolveLiveRealtimeAudience } =
  await import("../server/live-realtime-audience");
const { liveRouter } = await import("../server/live-router");
const { resetLiveRealtimeForTests } = await import("../server/live-realtime");
const { subscribeRealtime } = await import("../server/realtime-bus");
type RealtimeEvent = import("../server/realtime-bus").RealtimeEvent;

function dobYearsAgo(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

const HOST = 1;
const VIEWER = 2;
const EXPIRED = 3;
const LEFT = 4;
const BLOCKED = 5;
const BYSTANDER = 6;
const TEEN = 7;
const PICKY = 8; // an adult viewer who has blocked VIEWER (not the host)
const NOBODY = 99; // a connected id with no account at all
const EVERYONE = [HOST, VIEWER, EXPIRED, LEFT, BLOCKED, BYSTANDER, TEEN, PICKY];
const CANDIDATES = [...EVERYONE, NOBODY];

describe.skipIf(!hasSafetyPostgres)(
  "live realtime recipients against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);

    async function startStream(options: {
      circleId?: number;
      ready?: boolean;
    }): Promise<number> {
      const { rows } = await q(
        `insert into circles_app.streams ("hostId",title,status,"circleId","lastHeartbeatAt","readyAt")
         values ($1,'live','live',$2,now(),${options.ready === false ? "null" : "now()"}) returning id`,
        [HOST, options.circleId ?? null],
      );
      return rows[0].id as number;
    }
    async function watch(
      streamId: number,
      userId: number,
      state: "active" | "expired" | "left" = "active",
    ) {
      await q(
        `insert into circles_app."liveViewers" ("streamId","userId","lastSeenAt","leftAt",generation)
         values ($1,$2,${state === "expired" ? "now() - interval '5 minutes'" : "now()"},${
           state === "left" ? "now()" : "null"
         },1)`,
        [streamId, userId],
      );
    }
    async function circle(privacy: "public" | "private", space = "adult") {
      const { rows } = await q(
        `insert into circles_app.circles ("ownerId",name,description,category,privacy,space)
         values ($1,'Club','x','Art',$2,$3) returning id`,
        [HOST, privacy, space],
      );
      return rows[0].id as number;
    }
    async function member(circleId: number, userId: number, role: string) {
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values ($1,$2,$3)`,
        [circleId, userId, role],
      );
    }
    const streamAudience = (streamId: number, actorId?: number) =>
      resolveLiveRealtimeAudience(
        actorId === undefined
          ? { type: "live_stream", streamId }
          : { type: "live_stream", streamId, actorId },
        CANDIDATES,
      );
    const discoveryAudience = (streamId: number) =>
      resolveLiveRealtimeAudience(
        { type: "live_discovery", streamId },
        CANDIDATES,
      );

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
      resetLiveRealtimeForTests();
      await q(
        'truncate circles_app.users, circles_app.streams, circles_app."liveViewers", circles_app."liveChat" restart identity cascade',
      );
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,8) i`,
      );
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,8) i`,
      );
      for (const id of EVERYONE) {
        await confirmAge(id, dobYearsAgo(id === TEEN ? 16 : 30));
      }
      await q(
        `insert into circles_app."userBlocks" ("blockerId","blockedId") values ($1,$2),($3,$4)`,
        [BLOCKED, HOST, PICKY, VIEWER],
      );
    });
    afterEach(() => resetLiveRealtimeForTests());

    it("stream hints reach the host and current viewer leases only", async () => {
      const stream = await startStream({});
      await watch(stream, VIEWER);
      await watch(stream, EXPIRED, "expired");
      await watch(stream, LEFT, "left");
      await watch(stream, BLOCKED);
      await watch(stream, TEEN);
      await watch(stream, PICKY);

      // Expired and left leases, the blocked pair, the other age space and bystanders are out.
      expect(await streamAudience(stream)).toEqual([HOST, VIEWER, PICKY]);
    });

    it("drops recipients who cannot see the actor of a chat line", async () => {
      const stream = await startStream({});
      await watch(stream, VIEWER);
      await watch(stream, PICKY);
      expect(await streamAudience(stream, VIEWER)).toEqual([HOST, VIEWER]);
      expect(await streamAudience(stream, HOST)).toEqual([HOST, VIEWER, PICKY]);
    });

    it("only asks about connected candidates", async () => {
      const stream = await startStream({});
      await watch(stream, VIEWER);
      expect(
        await resolveLiveRealtimeAudience(
          { type: "live_stream", streamId: stream },
          [VIEWER],
        ),
      ).toEqual([VIEWER]);
      expect(
        await resolveLiveRealtimeAudience(
          { type: "live_stream", streamId: stream },
          [],
        ),
      ).toEqual([]);
      expect(
        await resolveLiveRealtimeAudience(
          { type: "live_stream", streamId: stream },
          [-1, 0, 1.5, Number.NaN] as number[],
        ),
      ).toEqual([]);
    });

    it("discovery of a public stream respects age space, blocks and readiness", async () => {
      const stream = await startStream({});
      expect(await discoveryAudience(stream)).toEqual([
        HOST,
        VIEWER,
        EXPIRED,
        LEFT,
        BYSTANDER,
        PICKY,
      ]);
      // A stream that never became ready was never discoverable: only its host hears.
      const preparing = await startStream({ ready: false });
      expect(await discoveryAudience(preparing)).toEqual([HOST]);
    });

    it("private circle streams reach approved members only", async () => {
      const club = await circle("private");
      await member(club, HOST, "owner");
      await member(club, VIEWER, "member");
      await member(club, BYSTANDER, "pending");
      const stream = await startStream({ circleId: club });
      // EXPIRED holds a lease row but is not a member (for example, just removed).
      await watch(stream, VIEWER);
      await watch(stream, EXPIRED);
      expect(await streamAudience(stream)).toEqual([HOST, VIEWER]);
      expect(await discoveryAudience(stream)).toEqual([HOST, VIEWER]);
    });

    it("public circle streams reach that circle's age space", async () => {
      const club = await circle("public");
      const stream = await startStream({ circleId: club });
      expect(await discoveryAudience(stream)).toEqual([
        HOST,
        VIEWER,
        EXPIRED,
        LEFT,
        BYSTANDER,
        PICKY,
      ]);
      const teenClub = await circle("public", "teen");
      const teenStream = await startStream({ circleId: teenClub });
      // The host is adult; nobody adult may read a teen circle, and the teen cannot see the host.
      expect(await discoveryAudience(teenStream)).toEqual([HOST]);
    });

    it("taken-down or missing streams reach nobody", async () => {
      const stream = await startStream({});
      await watch(stream, VIEWER);
      await q(
        `insert into circles_app."contentTakedowns" ("targetType","targetId",reason) values ('live_stream',$1,'test')`,
        [stream],
      );
      expect(await streamAudience(stream)).toEqual([]);
      expect(await discoveryAudience(stream)).toEqual([]);
      expect(await streamAudience(stream + 1000)).toEqual([]);
    });

    it("router chat and end publish to the authorized connected audience", async () => {
      const stream = await startStream({});
      await watch(stream, VIEWER);
      await watch(stream, PICKY);
      const seen = new Map<number, RealtimeEvent[]>();
      const offs = [HOST, VIEWER, BYSTANDER, PICKY].map((id) =>
        subscribeRealtime(id, (event) =>
          seen.set(id, [...(seen.get(id) ?? []), event]),
        ),
      );
      const caller = (id: number) =>
        liveRouter.createCaller({
          user: { id } as never,
          req: {} as never,
          res: {} as never,
        });
      try {
        await caller(VIEWER).sendChat({ streamId: stream, text: "hi" });
        const chat = { type: "live", streamId: stream, kind: "chat" };
        await vi.waitFor(() => {
          expect(seen.get(HOST)).toEqual([chat]);
          expect(seen.get(VIEWER)).toEqual([chat]);
        });
        // PICKY blocked VIEWER; BYSTANDER is not watching.
        expect(seen.get(PICKY)).toBeUndefined();
        expect(seen.get(BYSTANDER)).toBeUndefined();

        seen.clear();
        await caller(HOST).end({ streamId: stream, generation: 1 });
        const state = { type: "live", streamId: stream, kind: "state" };
        await vi.waitFor(() => {
          expect(seen.get(HOST)).toEqual(
            expect.arrayContaining([state, { type: "live_list" }]),
          );
          expect(seen.get(VIEWER)).toEqual(
            expect.arrayContaining([state, { type: "live_list" }]),
          );
          expect(seen.get(PICKY)).toEqual(
            expect.arrayContaining([state, { type: "live_list" }]),
          );
          expect(seen.get(BYSTANDER)).toEqual([{ type: "live_list" }]);
        });
        // Nothing carried content.
        for (const events of seen.values()) {
          for (const event of events) {
            expect(JSON.stringify(event)).not.toContain("hi");
          }
        }
      } finally {
        for (const off of offs) off();
      }
    });

    it("router join, reaction and leave publish to the stream audience", async () => {
      const stream = await startStream({});
      await watch(stream, VIEWER);
      const seen = new Map<number, RealtimeEvent[]>();
      const offs = [HOST, VIEWER, BYSTANDER].map((id) =>
        subscribeRealtime(id, (event) =>
          seen.set(id, [...(seen.get(id) ?? []), event]),
        ),
      );
      const caller = (id: number) =>
        liveRouter.createCaller({
          user: { id } as never,
          req: {} as never,
          res: {} as never,
        });
      const viewers = { type: "live", streamId: stream, kind: "viewers" };
      try {
        const session = await caller(BYSTANDER).join({ streamId: stream });
        await vi.waitFor(() => {
          expect(seen.get(HOST)).toEqual([viewers]);
          expect(seen.get(VIEWER)).toEqual([viewers]);
          expect(seen.get(BYSTANDER)).toEqual([viewers]);
        });

        seen.clear();
        await caller(BYSTANDER).react({ streamId: stream });
        const reaction = { type: "live", streamId: stream, kind: "reaction" };
        await vi.waitFor(() => {
          expect(seen.get(HOST)).toEqual([reaction]);
          expect(seen.get(VIEWER)).toEqual([reaction]);
        });

        seen.clear();
        resetLiveRealtimeForTests(); // the join opened a viewers window
        await caller(BYSTANDER).leave({
          streamId: stream,
          generation: session.generation,
        });
        await vi.waitFor(() => {
          expect(seen.get(HOST)).toEqual([viewers]);
          expect(seen.get(VIEWER)).toEqual([viewers]);
        });
        // The viewer who left no longer holds a lease, so is no longer in the audience.
        expect(seen.get(BYSTANDER)).toBeUndefined();
      } finally {
        for (const off of offs) off();
      }
    });

    it("notifies the room participants when an admin takes down a live stream or suspends its host", async () => {
      const { safetyRouter } = await import("../server/safety-router");
      await q(`update circles_app.users set role = 'admin' where id = $1`, [
        BYSTANDER,
      ]);
      const adminCaller = safetyRouter.createCaller({
        user: { id: BYSTANDER, role: "admin" } as never,
        req: {} as never,
        res: {} as never,
      });
      const stream = await startStream({});
      await watch(stream, VIEWER);
      const seen = new Map<number, RealtimeEvent[]>();
      const offs = [HOST, VIEWER].map((id) =>
        subscribeRealtime(id, (event) =>
          seen.set(id, [...(seen.get(id) ?? []), event]),
        ),
      );
      try {
        await adminCaller.adminTakedown({
          targetType: "live_stream",
          targetId: stream,
          reason: "Ended by admin",
        });
        const state = { type: "live", streamId: stream, kind: "state" };
        await vi.waitFor(() => {
          expect(seen.get(HOST)).toEqual(
            expect.arrayContaining([state, { type: "live_list" }]),
          );
          expect(seen.get(VIEWER)).toEqual(
            expect.arrayContaining([state, { type: "live_list" }]),
          );
        });
      } finally {
        for (const off of offs) off();
      }
    });

    it("a failed mutation publishes nothing", async () => {
      const stream = await startStream({});
      const seen: RealtimeEvent[] = [];
      const off = subscribeRealtime(HOST, (event) => seen.push(event));
      try {
        // BYSTANDER never joined, so the chat write is refused before commit.
        await expect(
          liveRouter
            .createCaller({
              user: { id: BYSTANDER } as never,
              req: {} as never,
              res: {} as never,
            })
            .sendChat({ streamId: stream, text: "nope" }),
        ).rejects.toThrow();
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(seen).toEqual([]);
      } finally {
        off();
      }
    });
  },
);
