import express from "express";
import { once } from "node:events";
import type { Server } from "node:http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { CirclesDatabase } from "../server/db";
import { startLiveCleanupPostgres } from "./helpers/live-cleanup-pg-fixture";

const seam = vi.hoisted(() => ({ db: null as CirclesDatabase | null }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
const push = vi.hoisted(() => ({ notifyUserPush: vi.fn(async () => {}) }));
vi.mock("../server/push-notifications", () => push);
// Synthetic P2P configuration: create does not connect to a provider or media network.
vi.mock("../server/live-transport", async (original) => {
  const actual = await original<typeof import("../server/live-transport")>();
  return {
    ...actual,
    loadLiveMediaTransport: () => actual.loadLiveMediaTransport({}),
  };
});
const { liveRouter } = await import("../server/live-router");
const { sendDueScheduleReminders } =
  await import("../server/scheduled-streams");
const { router } = await import("../server/_core/trpc");
const application = router({ live: liveRouter });

for (const major of [16, 17] as const)
  describe(`selected scheduling / actual HTTP + reduced private PG${major}`, () => {
    let fixture: Awaited<ReturnType<typeof startLiveCleanupPostgres>>;
    let server: Server | undefined;
    let origin = "";
    const client = (actorId: number) =>
      createTRPCClient<typeof application>({
        links: [
          httpBatchLink({
            url: `${origin}/trpc`,
            transformer: superjson,
            headers: { "x-synthetic-live-actor": String(actorId) },
            fetch: (url, init) =>
              fetch(url, {
                ...init,
                signal: AbortSignal.timeout(10_000),
                redirect: "error",
              }),
          }),
        ],
      });
    const ahead = (minutes = 10) =>
      new Date(Date.now() + minutes * 60_000).toISOString();
    const schedule = (
      actor = 1,
      circleId: number | undefined = 9,
      title = "Selected",
    ) =>
      client(actor).live.scheduleStream.mutate({
        title,
        startsAt: ahead(),
        circleId,
        viewerScope: actor,
      });
    const q = (text: string, values: unknown[] = []) =>
      fixture.owner.query(text, values);
    const streamCount = async () =>
      (
        await q(
          'SELECT count(*)::int AS n FROM circles_app.streams WHERE "hostId"=1 LIMIT 1',
        )
      ).rows[0].n as number;
    beforeAll(async () => {
      fixture = await startLiveCleanupPostgres(major);
      seam.db = fixture.db;
      const app = express();
      app.use(
        "/trpc",
        createExpressMiddleware({
          router: application,
          createContext: ({ req, res }) => {
            // Test-only authentication seam. No real sessions, OAuth, bearer or provider admission is claimed.
            const raw = req.headers["x-synthetic-live-actor"];
            const id =
              typeof raw === "string" && /^[1-3]$/.test(raw)
                ? Number(raw)
                : null;
            return {
              req,
              res,
              user: id === null ? null : { id, name: `Synthetic ${id}` },
            } as never;
          },
        }),
      );
      server = app.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (
        !address ||
        typeof address === "string" ||
        address.port === 3000 ||
        address.port === 8081
      )
        throw new Error("Fixture server ownership mismatch.");
      origin = `http://127.0.0.1:${address.port}`;
    });
    afterAll(async () => {
      if (server)
        await new Promise<void>((resolve, reject) =>
          server!.close((error) => (error ? reject(error) : resolve())),
        );
      seam.db = null;
      await fixture?.stop();
    });
    beforeEach(async () => {
      push.notifyUserPush.mockClear();
      await q(
        'TRUNCATE circles_app.users, circles_app.streams, circles_app."scheduledStreams", circles_app."activeHostLeases" RESTART IDENTITY CASCADE',
      );
      await q(
        `INSERT INTO circles_app.users (id,"openId",name) VALUES (1,'synthetic-schedule-1','Host'),(2,'synthetic-schedule-2','Other'),(3,'synthetic-schedule-3','Pending')`,
      );
      await q(
        `INSERT INTO circles_app."userAgeRecords" ("userId","dateOfBirth",status,"verificationMethod","verificationStatus") VALUES (1,'1990-01-01','accepted','synthetic','verified'),(2,'1990-01-01','accepted','synthetic','verified'),(3,'1990-01-01','accepted','synthetic','verified')`,
      );
      await q(
        `INSERT INTO circles_app.circles (id,"ownerId",name,description,category,privacy,space) VALUES (9,2,'Synthetic crew','Private scheduling','Art','private','adult')`,
      );
      await q(
        `INSERT INTO circles_app.memberships ("circleId","userId",role) VALUES (9,1,'member'),(9,2,'owner'),(9,3,'pending')`,
      );
    });
    it("persists circle scope and own inventory over real HTTP, rejecting wrong affinity", async () => {
      const row = await schedule();
      expect(row.circleId).toBe(9);
      expect(
        (
          await client(1).live.upcomingScheduledStreams.query({
            viewerScope: 1,
          })
        ).map((item) => item.id),
      ).toEqual([row.id]);
      expect(
        await client(2).live.upcomingScheduledStreams.query({ viewerScope: 2 }),
      ).toEqual([]);
      await expect(
        client(2).live.upcomingScheduledStreams.query({ viewerScope: 1 }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      await expect(
        client(2).live.cancelScheduledStream.mutate({
          id: row.id,
          viewerScope: 1,
        }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      await expect(
        client(2).live.cancelScheduledStream.mutate({
          id: row.id,
          viewerScope: 2,
        }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      expect(
        (await client(1).live.upcomingScheduledStreams.query()).length,
      ).toBe(1);
    });
    it("links exactly the selected same-circle plan, not the earlier plan or global plan", async () => {
      const earlier = await schedule(1, 9, "Earlier");
      const selected = await schedule(1, 9, "Selected");
      const global = await client(1).live.scheduleStream.mutate({
        title: "Global",
        startsAt: ahead(),
        viewerScope: 1,
      });
      const created = await client(1).live.create.mutate({
        title: selected.title,
        circleId: 9,
        scheduledStreamId: selected.id,
        viewerScope: 1,
      });
      expect(created.circleId).toBe(9);
      const rows = await q(
        'SELECT id,"startedStreamId" FROM circles_app."scheduledStreams" WHERE "hostId"=1 ORDER BY id LIMIT 10',
      );
      expect(rows.rows).toEqual([
        { id: earlier.id, startedStreamId: null },
        { id: selected.id, startedStreamId: created.id },
        { id: global.id, startedStreamId: null },
      ]);
      expect(
        (await client(1).live.upcomingScheduledStreams.query())
          .map((item) => item.id)
          .sort(),
      ).toEqual([earlier.id, global.id].sort());
      expect(await sendDueScheduleReminders()).toEqual({ sent: 2 });
      expect(push.notifyUserPush).toHaveBeenCalledTimes(2); // Provider push is a double, never remote delivery proof.
    });
    it("rolls back create when a selected schedule belongs to another actor", async () => {
      const other = await schedule(2);
      await expect(
        client(1).live.create.mutate({
          title: other.title,
          circleId: 9,
          scheduledStreamId: other.id,
          viewerScope: 1,
        }),
      ).rejects.toMatchObject({ data: { code: "PRECONDITION_FAILED" } });
      expect(await streamCount()).toBe(0);
      expect(
        (
          await q(
            'SELECT "streamId" FROM circles_app."activeHostLeases" WHERE "hostId"=1 LIMIT 1',
          )
        ).rows,
      ).toEqual([]);
    });
    it("rolls back create for wrong scope or changed title without relinking another plan", async () => {
      const selected = await schedule();
      for (const input of [
        { title: selected.title, scheduledStreamId: selected.id },
        { title: "Changed", circleId: 9, scheduledStreamId: selected.id },
      ])
        await expect(
          client(1).live.create.mutate({ ...input, viewerScope: 1 }),
        ).rejects.toMatchObject({ data: { code: "PRECONDITION_FAILED" } });
      expect(await streamCount()).toBe(0);
      expect(
        (await client(1).live.upcomingScheduledStreams.query())[0]?.id,
      ).toBe(selected.id);
    });
    it("cancelled and nonexistent selections have equivalent unavailability and no stream write", async () => {
      const selected = await schedule();
      await client(1).live.cancelScheduledStream.mutate({
        id: selected.id,
        viewerScope: 1,
      });
      for (const id of [selected.id, 999_999])
        await expect(
          client(1).live.create.mutate({
            title: selected.title,
            circleId: 9,
            scheduledStreamId: id,
            viewerScope: 1,
          }),
        ).rejects.toMatchObject({ data: { code: "PRECONDITION_FAILED" } });
      expect(await streamCount()).toBe(0);
      expect(await client(1).live.upcomingScheduledStreams.query()).toEqual([]);
      expect(await sendDueScheduleReminders()).toEqual({ sent: 0 });
    });
    it("does not claim a selected schedule more than 24 hours away", async () => {
      const selected = await client(1).live.scheduleStream.mutate({
        title: "Later",
        circleId: 9,
        startsAt: ahead(2 * 24 * 60),
        viewerScope: 1,
      });
      await expect(
        client(1).live.create.mutate({
          title: selected.title,
          circleId: 9,
          scheduledStreamId: selected.id,
          viewerScope: 1,
        }),
      ).rejects.toMatchObject({ data: { code: "PRECONDITION_FAILED" } });
      expect(await streamCount()).toBe(0);
    });
    it("rechecks approved membership on schedule and start; pending members cannot host", async () => {
      const selected = await schedule();
      await q(
        'UPDATE circles_app.memberships SET role=\'pending\' WHERE "circleId"=9 AND "userId"=1',
      );
      await expect(schedule()).rejects.toMatchObject({
        data: { code: "NOT_FOUND" },
      });
      await expect(
        client(1).live.create.mutate({
          title: selected.title,
          circleId: 9,
          scheduledStreamId: selected.id,
          viewerScope: 1,
        }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      await expect(schedule(3)).rejects.toMatchObject({
        data: { code: "NOT_FOUND" },
      });
      expect(await streamCount()).toBe(0);
      await client(1).live.cancelScheduledStream.mutate({
        id: selected.id,
        viewerScope: 1,
      });
    });
  });
