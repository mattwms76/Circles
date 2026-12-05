import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";
import { readFileSync } from "node:fs";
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
import type { CirclesDatabase } from "../server/db";
import { startLiveCleanupPostgres } from "./helpers/live-cleanup-pg-fixture";
import { liveProviderIdentity } from "../shared/live-provider-identity";
import {
  loadLiveKitConfiguration,
  liveKitRoomName,
} from "../server/livekit-config";
import {
  setLiveKitRoomServiceFactory,
  forgetLiveKitRoomReconciliation,
  type LiveKitRoomService,
  type LiveKitRoomServiceFactory,
} from "../server/livekit-rooms";
import {
  claimLiveCleanup,
  drainLiveCleanup,
  enqueueLiveCleanupInTransaction,
  settleLiveCleanup,
  rearmRecentLiveCleanup,
  purgeCompletedLiveCleanup,
} from "../server/live-cleanup";
import { endLiveStreamsInTransaction } from "../server/live-stream-ending";
import {
  expireLiveStreams,
  reconcileOneLiveStream,
  reconcileLiveStreams,
} from "../server/live-maintenance";
import { streams } from "../drizzle/live-schema";
import { eq, sql } from "drizzle-orm";

const seam = vi.hoisted(() => ({ db: null as CirclesDatabase | null }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
vi.mock("../server/live-transport", async (original) => {
  const actual = await original<typeof import("../server/live-transport")>();
  return {
    ...actual,
    loadLiveMediaTransport: () =>
      actual.loadLiveMediaTransport({
        LIVEKIT_URL: "ws://127.0.0.1:7880",
        LIVEKIT_API_KEY: "synthetic",
        LIVEKIT_API_SECRET: "synthetic-live-provider-secret",
      }),
  };
});
const { liveRouter } = await import("../server/live-router");
const config = loadLiveKitConfiguration({
  LIVEKIT_URL: "ws://127.0.0.1:7880",
  LIVEKIT_API_KEY: "synthetic",
  LIVEKIT_API_SECRET: "synthetic-live-provider-secret",
})!;
const identity = (
  userId: number,
  generation: number,
  role: "host" | "viewer" = "viewer",
) => liveProviderIdentity({ streamId: 71, userId, generation, role });
const room = liveKitRoomName(71, 1);

for (const major of [16, 17] as const)
  describe(`Live cleanup / actual reduced PG${major} private schema + provider double`, () => {
    let fixture: Awaited<ReturnType<typeof startLiveCleanupPostgres>>;
    let previous: LiveKitRoomServiceFactory | undefined;
    const connected = new Map<
      string,
      Map<string, { identity: string; attributes: Record<string, string> }>
    >();
    let failure = false;
    let afterList: (() => Promise<void>) | undefined;
    const caller = (id: number) =>
      liveRouter.createCaller({ user: { id }, req: {}, res: {} } as never);
    const q = (text: string, values: unknown[] = []) =>
      fixture.owner.query(text, values);
    const add = (
      who: number,
      generation: number,
      role: "host" | "viewer" = "viewer",
      targetRoom = room,
    ) => {
      const participants = connected.get(targetRoom) ?? new Map();
      const id = identity(who, generation, role);
      participants.set(id, {
        identity: id,
        attributes: {
          "circles.role": role,
          "circles.generation": String(generation),
        },
      });
      connected.set(targetRoom, participants);
    };
    beforeAll(async () => {
      fixture = await startLiveCleanupPostgres(major);
      seam.db = fixture.db;
    }, 60_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      forgetLiveKitRoomReconciliation();
      failure = false;
      afterList = undefined;
      connected.clear();
      previous = setLiveKitRoomServiceFactory(
        () =>
          ({
            deleteRoom: async (name: string) => {
              if (failure) throw new Error("synthetic provider outage");
              connected.delete(name);
            },
            removeParticipant: async (name: string, id: string) => {
              if (failure) throw new Error("synthetic provider outage");
              connected.get(name)?.delete(id);
            },
            getParticipant: async (name: string, id: string) => {
              const found = connected.get(name)?.get(id);
              if (!found)
                throw Object.assign(new Error("missing"), { status: 404 });
              return found;
            },
            listParticipants: async (name: string) => {
              if (failure) throw new Error("synthetic provider outage");
              const snapshot = [...(connected.get(name)?.values() ?? [])];
              await afterList?.();
              return snapshot;
            },
          }) as unknown as LiveKitRoomService,
      );
      await q(
        'TRUNCATE circles_app.users, circles_app.streams, circles_app."liveViewers", circles_app."liveSignals", circles_app."liveChat", circles_app."scheduledStreams", circles_app."activeHostLeases", circles_app."liveCleanupJobs" RESTART IDENTITY CASCADE',
      );
      await q(
        `INSERT INTO circles_app.users (id,"openId",name) VALUES (1,'synthetic-live-1','Host'),(2,'synthetic-live-2','Viewer'),(3,'synthetic-live-3','New viewer')`,
      );
      await q(
        `INSERT INTO circles_app."userAgeRecords" ("userId","dateOfBirth",status,"verificationMethod","verificationStatus") SELECT id,'1990-01-01','accepted','synthetic','verified' FROM circles_app.users WHERE id IN (1,2,3)`,
      );
      await q(
        `INSERT INTO circles_app.circles (id,"ownerId",name,description,category,privacy,space) VALUES (1,1,'Synthetic circle','','Art','private','adult')`,
      );
      await q(
        `INSERT INTO circles_app.memberships ("circleId","userId",role) VALUES (1,1,'owner'),(1,2,'member'),(1,3,'member')`,
      );
      await q(
        `INSERT INTO circles_app.streams (id,"hostId",title,"circleId","readyAt","lastHeartbeatAt") VALUES (71,1,'Synthetic live',1,now(),now())`,
      );
      await q(
        `INSERT INTO circles_app."activeHostLeases" ("hostId","streamId","lastHeartbeatAt") VALUES (1,71,now())`,
      );
      await q(
        `INSERT INTO circles_app."liveViewers" ("streamId","userId",generation,"lastSeenAt") VALUES (71,2,1,now())`,
      );
    });
    afterEach(() => {
      if (previous) setLiveKitRoomServiceFactory(previous);
    });

    it("executes the owner guard and exact private lease/grant/RLS constraints", async () => {
      const columns = await q(
        `SELECT column_name, data_type, is_nullable, ordinal_position FROM information_schema.columns WHERE table_schema='circles_app' AND table_name='liveCleanupJobs' ORDER BY ordinal_position LIMIT 20`,
      );
      expect(columns.rows.map((row) => row.column_name)).toEqual([
        "id",
        "targetKey",
        "streamId",
        "room",
        "identity",
        "state",
        "attempts",
        "nextAttemptAt",
        "leaseUntil",
        "claimToken",
        "errorCategory",
        "createdAt",
        "completedAt",
      ]);
      const rls = await q(
        `SELECT relrowsecurity, relforcerowsecurity FROM pg_catalog.pg_class WHERE oid='circles_app."liveCleanupJobs"'::regclass LIMIT 1`,
      );
      expect(rls.rows).toEqual([
        { relrowsecurity: true, relforcerowsecurity: true },
      ]);
      const grants = await q(
        `SELECT has_column_privilege('circles_app_runtime','circles_app."liveCleanupJobs"','room','UPDATE') AS redirect, has_column_privilege('circles_app_runtime','circles_app."liveCleanupJobs"','state','UPDATE') AS settle, has_table_privilege('anon','circles_app."liveCleanupJobs"','SELECT') AS exposed LIMIT 1`,
      );
      expect(grants.rows).toEqual([
        { redirect: false, settle: true, exposed: false },
      ]);
      await expect(
        fixture.db.execute(
          sql`UPDATE circles_app."liveCleanupJobs" SET room='bad'`,
        ),
      ).rejects.toThrow();
      const client = await fixture.owner.connect();
      try {
        await expect(
          client.query(
            "SET circles.dbpolicy_approval = '';\n" +
              readFileSync(
                "operations/migrations/0063_circles_live_cleanup.sql",
                "utf8",
              ),
          ),
        ).rejects.toThrow(/owner approval/);
        await client.query("ROLLBACK");
        await client.query(
          "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
        );
        await expect(
          client.query(
            `INSERT INTO circles_app."liveCleanupJobs" ("targetKey","streamId",room,state,"leaseUntil") VALUES ('circles-live-71/*',71,'circles-live-71','leased',now())`,
          ),
        ).rejects.toThrow(/live_cleanup_state/);
      } finally {
        client.release();
      }
    });

    it("commits ending cleanup without provider finalization and retries after outage/row deletion", async () => {
      add(1, 1, "host");
      add(2, 1);
      const notices = await fixture.db.transaction((tx) =>
        endLiveStreamsInTransaction(tx, [71]),
      );
      expect(notices[0]?.recipientIds.sort()).toEqual([1, 2]);
      expect(
        (
          await q(
            'SELECT state, attempts FROM circles_app."liveCleanupJobs" ORDER BY id LIMIT 10',
          )
        ).rows,
      ).toEqual([
        { state: "pending", attempts: 0 },
        { state: "pending", attempts: 0 },
      ]);
      // Isolated owner fixture purge follows actual 0031 child-history FK ordering.
      // Durable captured targets must outlive both ephemera and the legitimately purged parent.
      await q('DELETE FROM circles_app."liveViewers" WHERE "streamId"=71');
      await q("DELETE FROM circles_app.streams WHERE id=71");
      failure = true;
      expect(
        await drainLiveCleanup(fixture.db, { configuration: config }),
      ).toMatchObject({ retried: 2, confirmed: 0 });
      expect(
        (
          await q(
            'SELECT state, "errorCategory" FROM circles_app."liveCleanupJobs" ORDER BY id LIMIT 10',
          )
        ).rows.every(
          (row) =>
            row.state === "pending" && row.errorCategory === "provider_failure",
        ),
      ).toBe(true);
      await q(
        'UPDATE circles_app."liveCleanupJobs" SET "nextAttemptAt"=now()-interval \'1 second\'',
      );
      failure = false;
      expect(
        await drainLiveCleanup(fixture.db, { configuration: config }),
      ).toMatchObject({ confirmed: 2 });
      expect(connected.has(room)).toBe(false);
      expect(
        await drainLiveCleanup(fixture.db, { configuration: config }),
      ).toMatchObject({ confirmed: 0 });
    });

    it("fences expired claims and SKIP LOCKED duplicate workers", async () => {
      await fixture.db.transaction((tx) =>
        enqueueLiveCleanupInTransaction(tx, {
          streamId: 71,
          hostGeneration: 1,
          identity: null,
        }),
      );
      const [first, other] = await Promise.all([
        claimLiveCleanup(fixture.db),
        claimLiveCleanup(fixture.db),
      ]);
      const old = first ?? other;
      expect(old).not.toBeNull();
      expect([first, other].filter(Boolean)).toHaveLength(1);
      await q(
        'UPDATE circles_app."liveCleanupJobs" SET "leaseUntil"=now()-interval \'1 second\' WHERE id=$1',
        [old!.id],
      );
      const replacement = await claimLiveCleanup(fixture.db);
      expect(replacement?.claimToken).not.toBe(old!.claimToken);
      expect(await settleLiveCleanup(fixture.db, old!, null)).toBe(false);
      expect(await settleLiveCleanup(fixture.db, replacement!, null)).toBe(
        true,
      );
    });

    it("delayed successful leave cannot remove a replacement generation", async () => {
      add(2, 1);
      await caller(2).leave({ streamId: 71, generation: 1 });
      const replacement = await caller(2).join({ streamId: 71 });
      add(2, replacement.generation);
      await drainLiveCleanup(fixture.db, { configuration: config });
      expect(connected.get(room)?.has(identity(2, 1))).toBe(false);
      expect(
        connected.get(room)?.has(identity(2, replacement.generation)),
      ).toBe(true);
      await expect(
        caller(2).leave({ streamId: 71, generation: 1 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("lists BEFORE current authority and retains a newly joined viewer/replacement", async () => {
      add(1, 1, "host");
      add(2, 1);
      const [candidate] = await fixture.db
        .select()
        .from(streams)
        .where(eq(streams.id, 71))
        .limit(1);
      afterList = async () => {
        afterList = undefined;
        const newer = await caller(2).join({ streamId: 71 });
        add(2, newer.generation);
        const fresh = await caller(3).join({ streamId: 71 });
        add(3, fresh.generation);
      };
      await reconcileOneLiveStream(fixture.db, candidate!, config);
      await drainLiveCleanup(fixture.db, { configuration: config });
      expect([...connected.get(room)!.keys()].sort()).toEqual(
        [identity(1, 1, "host"), identity(2, 2), identity(3, 1)].sort(),
      );
    });

    it("independently expires host lease/setup even with failed provider and no heartbeat", async () => {
      await q(
        `UPDATE circles_app.streams SET "lastHeartbeatAt"=now()-interval '46 seconds' WHERE id=71`,
      );
      failure = true;
      expect(await expireLiveStreams(fixture.db)).toEqual({
        examined: 1,
        ended: 1,
      });
      expect(
        (await q("SELECT status FROM circles_app.streams WHERE id=71 LIMIT 1"))
          .rows,
      ).toEqual([{ status: "ended" }]);
      expect(
        (
          await q(
            'SELECT "streamId" FROM circles_app."activeHostLeases" WHERE "hostId"=1 LIMIT 1',
          )
        ).rows,
      ).toEqual([{ streamId: null }]);
      await q(
        `UPDATE circles_app.streams SET status='live', "readyAt"=null,"createdAt"=now()-interval '91 seconds',"lastHeartbeatAt"=now() WHERE id=71`,
      );
      expect((await expireLiveStreams(fixture.db)).ended).toBe(1);
    });

    it("setup:true cannot skip reconciliation after readiness and cannot itself mark ready", async () => {
      await expect(
        caller(1).heartbeat({
          streamId: 71,
          generation: 1,
          setup: true,
          ready: true,
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      add(1, 1, "host");
      add(2, 1);
      await q(
        'DELETE FROM circles_app.memberships WHERE "circleId"=1 AND "userId"=2',
      );
      await expect(
        caller(1).heartbeat({ streamId: 71, generation: 1, setup: true }),
      ).resolves.toEqual({ success: true, hostGeneration: 1 });
      await drainLiveCleanup(fixture.db, { configuration: config });
      expect(connected.get(room)?.has(identity(2, 1))).toBe(false);
      expect(connected.get(room)?.has(identity(1, 1, "host"))).toBe(true);
    });

    it("host reload owns a new room and old-room cleanup cannot remove it", async () => {
      add(1, 1, "host");
      add(2, 1);
      const replacement = await caller(1).join({ streamId: 71 });
      const newRoom = liveKitRoomName(71, replacement.generation);
      add(1, replacement.generation, "host", newRoom);
      expect(replacement.sfu?.room).toBe(newRoom);
      await drainLiveCleanup(fixture.db, { configuration: config });
      expect(connected.has(room)).toBe(false);
      expect(
        connected
          .get(newRoom)
          ?.has(identity(1, replacement.generation, "host")),
      ).toBe(true);
      expect(
        (await caller(2).heartbeat({ streamId: 71, generation: 1 }))
          .hostGeneration,
      ).toBe(replacement.generation);
    });

    it("rearms recent successful exact cleanup and never requeues pruned historical ended rows", async () => {
      add(2, 1);
      await caller(2).leave({ streamId: 71, generation: 1 });
      await drainLiveCleanup(fixture.db, { configuration: config });
      add(2, 1); // Provider double represents reconnection with a still-valid old token.
      await q(
        'UPDATE circles_app."liveCleanupJobs" SET "nextAttemptAt"=now()-interval \'1 second\'',
      );
      expect(await rearmRecentLiveCleanup(fixture.db)).toBe(1);
      await drainLiveCleanup(fixture.db, { configuration: config });
      expect(connected.get(room)?.has(identity(2, 1))).toBe(false);
      await fixture.db.transaction((tx) =>
        endLiveStreamsInTransaction(tx, [71]),
      );
      await drainLiveCleanup(fixture.db, { configuration: config });
      await q(
        'UPDATE circles_app."liveCleanupJobs" SET "completedAt"=now()-interval \'2 days\'',
      );
      expect(await purgeCompletedLiveCleanup(fixture.db)).toBe(3);
      expect(
        (await reconcileLiveStreams(fixture.db, { configuration: config }))
          .examined,
      ).toBe(0);
      await q(
        `INSERT INTO circles_app.streams (id,"hostId",title,status,"circleId") VALUES (72,1,'Legacy ended','ended',1)`,
      );
      expect(
        await reconcileLiveStreams(fixture.db, { configuration: null }),
      ).toMatchObject({ examined: 1, queued: 2 });
      expect(
        (
          await q(
            'SELECT "cleanupQueuedAt" IS NOT NULL AS captured FROM circles_app.streams WHERE id=72 LIMIT 1',
          )
        ).rows,
      ).toEqual([{ captured: true }]);
    });

    it("actual HTTP→tRPC→service→PG schedules and starts only matching authorized circle scope", async () => {
      const app = express();
      app.use(
        "/trpc",
        createExpressMiddleware({
          router: liveRouter,
          createContext: () => ({ user: { id: 1 }, req: {}, res: {} }) as never,
        }),
      );
      const server = app.listen(0, "127.0.0.1");
      await new Promise<void>((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
      });
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Missing fixture HTTP address");
      const client = createTRPCClient<typeof liveRouter>({
        links: [
          httpBatchLink({
            url: `http://127.0.0.1:${address.port}/trpc`,
            transformer: superjson,
            fetch: (url, init) =>
              fetch(url, { ...init, signal: AbortSignal.timeout(5_000) }),
          }),
        ],
      });
      try {
        const startsAt = new Date(Date.now() + 10 * 60_000).toISOString();
        const scoped = await client.scheduleStream.mutate({
          title: "Circle schedule",
          startsAt,
          circleId: 1,
        });
        const global = await client.scheduleStream.mutate({
          title: "Global schedule",
          startsAt,
        });
        await q(
          `UPDATE circles_app.streams SET "lastHeartbeatAt"=now()-interval '46 seconds' WHERE id=71`,
        );
        const started = await client.create.mutate({
          title: "Start circle",
          circleId: 1,
        });
        const rows = await q(
          'SELECT id,"startedStreamId" FROM circles_app."scheduledStreams" WHERE id IN ($1,$2) ORDER BY id LIMIT 2',
          [scoped.id, global.id],
        );
        expect(rows.rows).toEqual([
          { id: scoped.id, startedStreamId: started.id },
          { id: global.id, startedStreamId: null },
        ]);
        await expect(
          client.scheduleStream.mutate({
            title: "Unavailable",
            startsAt,
            circleId: 999,
          }),
        ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
    });
  });
