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

const seam = vi.hoisted(() => ({
  db: null as unknown,
  sfu: false,
  closedRooms: [] as number[],
}));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
vi.mock("../server/live-handlers-shared", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../server/live-handlers-shared")>();
  return {
    ...original,
    loadLiveTransportOrNull: () =>
      seam.sfu
        ? ({ kind: "sfu", livekit: {} } as never)
        : original.loadLiveTransportOrNull(),
  };
});
vi.mock("../server/livekit-config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/livekit-config")>()),
  loadLiveKitConfiguration: () =>
    seam.sfu
      ? ({
          url: "wss://synthetic.invalid",
          apiKey: "synthetic",
          apiSecret: "synthetic",
        } as never)
      : null,
}));
vi.mock("../server/livekit-rooms", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/livekit-rooms")>()),
  executeLiveKitCleanup: vi.fn(
    async (
      _config: unknown,
      target: { room: string; identity: string | null },
    ) => {
      if (target.identity === null)
        seam.closedRooms.push(
          Number(target.room.match(/^circles-live-(\d+)(?:-g\d+)?$/)?.[1]),
        );
    },
  ),
}));

const { confirmAge } = await import("../server/age-service");
const { socialRouter } = await import("../server/social-router");
const { liveRouter } = await import("../server/live-router");
const { resetLiveRealtimeForTests } = await import("../server/live-realtime");
const { subscribeRealtime } = await import("../server/realtime-bus");
const { isAuthorizedSocialMedia } =
  await import("../server/_core/storageProxy");
type RealtimeEvent = import("../server/realtime-bus").RealtimeEvent;

function adultDob(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

const OWNER = 1;
const HOST = 2;
const VIEWER = 3;
const OUTSIDER = 4;
const GLOBAL_HOST = 5;
const CIRCLE = 500;
const CIRCLE_STREAM = 70;
const GLOBAL_STREAM = 71;
const THUMB_KEY = `social-encrypted/${HOST}/0000000a-4d5e-4f70-8a9b-0c1d2e3f4a5b.jpg.enc`;
const THUMB_URL = `/media/${THUMB_KEY}`;

/**
 * Deleting a circle must not turn its live stream into a global one. streams.circleId is
 * ON DELETE SET NULL (0031) and a circle-less stream is listed to the whole age space, so the
 * stream has to be ended in the same transaction before the circle row goes.
 */
describe.skipIf(!hasSafetyPostgres)(
  "Deleting a circle with a live stream against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);
    const social = (id: number) =>
      socialRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });
    const live = (id: number) =>
      liveRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
      // The production relationship 0031 adds (the fixture omits 0031 because it needs pg_cron).
      await fixture.pool.query(`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_constraint
            WHERE conname = 'live_stream_circle_tombstone_fkey'
          ) THEN
            ALTER TABLE circles_app.streams
              ADD CONSTRAINT live_stream_circle_tombstone_fkey
              FOREIGN KEY ("circleId") REFERENCES circles_app.circles(id) ON DELETE SET NULL;
          END IF;
        END $$;
      `);
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);

    beforeEach(async () => {
      seam.sfu = false;
      seam.closedRooms = [];
      resetLiveRealtimeForTests();
      await q(
        `truncate circles_app.users, circles_app.streams, circles_app."liveViewers",
           circles_app."liveSignals", circles_app."activeHostLeases",
           circles_app."scheduledStreams" restart identity cascade`,
      );
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,5) i`,
      );
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,5) i`,
      );
      for (const id of [OWNER, HOST, VIEWER, OUTSIDER, GLOBAL_HOST]) {
        await confirmAge(id, adultDob(30));
      }
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space)
         values ($1,$2,'Club','x','Art','private','adult')`,
        [CIRCLE, OWNER],
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role)
         values ($1,$2,'owner'),($1,$3,'member'),($1,$4,'member')`,
        [CIRCLE, OWNER, HOST, VIEWER],
      );
      await q(
        `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes)
         values ($1,$2,$3,'image/jpeg',100)`,
        [HOST, THUMB_KEY, THUMB_URL],
      );
      await q(
        `insert into circles_app.streams (id,"hostId",title,status,"circleId",thumbnail,"lastHeartbeatAt","readyAt","hostGeneration")
         values ($1,$2,'Circle show','live',$3,$4,now(),now(),1),
                ($5,$6,'Global show','live',null,'',now(),now(),1)`,
        [CIRCLE_STREAM, HOST, CIRCLE, THUMB_URL, GLOBAL_STREAM, GLOBAL_HOST],
      );
      await q(
        `insert into circles_app."activeHostLeases" ("hostId","streamId","lastHeartbeatAt")
         values ($1,$2,now()),($3,$4,now())`,
        [HOST, CIRCLE_STREAM, GLOBAL_HOST, GLOBAL_STREAM],
      );
      await q(
        `insert into circles_app."liveViewers" ("streamId","userId","lastSeenAt",generation)
         values ($1,$2,now(),1)`,
        [CIRCLE_STREAM, VIEWER],
      );
      await q(
        `insert into circles_app."scheduledStreams" ("hostId","circleId",title,"startsAt")
         values ($1,$2,'Later',now() + interval '2 hours')`,
        [HOST, CIRCLE],
      );
    });

    const listedIds = async (viewer: number) =>
      (await live(viewer).list({})).map((stream) => stream.id);

    it("ends the circle's live stream and keeps it out of everyone's live list", async () => {
      // Before: only circle members see the circle stream.
      expect(await listedIds(OUTSIDER)).toEqual([GLOBAL_STREAM]);
      expect((await listedIds(VIEWER)).sort()).toEqual(
        [CIRCLE_STREAM, GLOBAL_STREAM].sort(),
      );

      await expect(
        social(OWNER).deleteCircle({ circleId: CIRCLE }),
      ).resolves.toEqual({ success: true });

      const { rows } = await q(
        `select id, status, "endedAt" is not null as ended, "circleId" from circles_app.streams order by id`,
      );
      expect(rows).toEqual([
        { id: CIRCLE_STREAM, status: "ended", ended: true, circleId: null },
        { id: GLOBAL_STREAM, status: "live", ended: false, circleId: null },
      ]);
      const leases = await q(
        `select "hostId","streamId" from circles_app."activeHostLeases" order by "hostId"`,
      );
      expect(leases.rows).toEqual([
        { hostId: HOST, streamId: null },
        { hostId: GLOBAL_HOST, streamId: GLOBAL_STREAM },
      ]);

      // The former circle stream, now circle-less, is listed to no one.
      for (const viewer of [OUTSIDER, VIEWER, HOST]) {
        expect(await listedIds(viewer)).toEqual([GLOBAL_STREAM]);
      }
    });

    it("refuses to join or signal the ended stream, for outsiders and former members alike", async () => {
      await social(OWNER).deleteCircle({ circleId: CIRCLE });
      for (const viewer of [OUTSIDER, VIEWER]) {
        await expect(
          live(viewer).join({ streamId: CIRCLE_STREAM }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(
          live(viewer).signals({ streamId: CIRCLE_STREAM, generation: 1 }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
      }
    });

    it("never makes the ended stream's thumbnail public", async () => {
      const allowed = async (viewer: number | null) =>
        (await isAuthorizedSocialMedia(
          fixture.db as never,
          THUMB_KEY,
          viewer,
        )) !== null;
      expect(await allowed(OUTSIDER)).toBe(false);
      expect(await allowed(null)).toBe(false);
      await social(OWNER).deleteCircle({ circleId: CIRCLE });
      expect(await allowed(OUTSIDER)).toBe(false);
      expect(await allowed(null)).toBe(false);
    });

    it("cancels the circle's schedules and notifies the room after commit", async () => {
      seam.sfu = true;
      const seen = new Map<number, RealtimeEvent[]>();
      const offs = [HOST, VIEWER].map((id) =>
        subscribeRealtime(id, (event) =>
          seen.set(id, [...(seen.get(id) ?? []), event]),
        ),
      );
      try {
        await social(OWNER).deleteCircle({ circleId: CIRCLE });
        const scheduled = await q(
          `select count(*)::int as n from circles_app."scheduledStreams"
           where "circleId" = $1 and "cancelledAt" is null`,
          [CIRCLE],
        );
        expect(scheduled.rows[0].n).toBe(0);
        expect([...new Set(seam.closedRooms)]).toEqual([CIRCLE_STREAM]);
        const ended = { type: "live", streamId: CIRCLE_STREAM, kind: "state" };
        await vi.waitFor(() => {
          for (const id of [HOST, VIEWER]) {
            expect(seen.get(id)).toContainEqual(ended);
            expect(seen.get(id)).toContainEqual({ type: "live_list" });
          }
        });
      } finally {
        for (const off of offs) off();
      }
    });

    it("leaves the stream live when someone other than the owner tries to delete", async () => {
      await expect(
        social(HOST).deleteCircle({ circleId: CIRCLE }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const { rows } = await q(
        `select status from circles_app.streams where id = $1`,
        [CIRCLE_STREAM],
      );
      expect(rows[0].status).toBe("live");
    });
  },
);
