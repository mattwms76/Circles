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

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { confirmAge } = await import("../server/age-service");
const { socialRouter } = await import("../server/social-router");
const { liveRouter } = await import("../server/live-router");
const { currentLivePeerAuthorityInTransaction } =
  await import("../server/live-service");

function dobYearsAgo(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "blocking ends live viewing between the two people",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const ctx = (id: number) => ({
      user: { id } as never,
      req: {} as never,
      res: {} as never,
    });
    const HOST = 1;
    const VIEWER = 2;
    const OTHER = 3;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);

    async function startStream(hostId: number): Promise<number> {
      const { rows } = await q(
        `insert into circles_app.streams ("hostId",title,status,"lastHeartbeatAt","readyAt")
         values ($1,'live','live',now(),now()) returning id`,
        [hostId],
      );
      return rows[0].id as number;
    }
    async function watch(streamId: number, userId: number) {
      await q(
        `insert into circles_app."liveViewers" ("streamId","userId","lastSeenAt",generation)
         values ($1,$2,now(),1)`,
        [streamId, userId],
      );
    }
    async function authorityUserIds(streamId: number): Promise<number[]> {
      const [stream] = (
        await q(`select * from circles_app.streams where id=$1`, [streamId])
      ).rows;
      const viewers = await fixture.db.transaction((tx) =>
        currentLivePeerAuthorityInTransaction(
          tx as never,
          stream,
          null,
          Date.now(),
        ),
      );
      return viewers.map((viewer) => viewer.userId);
    }

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      // Streams and viewer rows are listed too: once the live-host link to users exists, truncating
      // users restarts the stream ids while viewer rows (no foreign key to streams) would survive.
      await q(
        'truncate circles_app.users, circles_app.streams, circles_app."liveViewers" restart identity cascade',
      );
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,3) i`,
      );
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,3) i`,
      );
      for (const id of [HOST, VIEWER, OTHER]) {
        await confirmAge(id, dobYearsAgo(30));
      }
    });

    it("marks live viewer rows left in both directions when either person blocks", async () => {
      const hostStream = await startStream(HOST);
      const viewerStream = await startStream(VIEWER);
      await watch(hostStream, VIEWER);
      await watch(viewerStream, HOST);
      await watch(hostStream, OTHER);

      await socialRouter.createCaller(ctx(HOST)).block({ userId: VIEWER });

      const { rows } = await q(
        `select "streamId","userId","leftAt" is not null as left
         from circles_app."liveViewers" order by "streamId","userId"`,
      );
      expect(rows).toEqual([
        { streamId: hostStream, userId: VIEWER, left: true },
        { streamId: hostStream, userId: OTHER, left: false },
        { streamId: viewerStream, userId: HOST, left: true },
      ]);
    });

    it("leaves viewers the host cannot see out of the host's peer authority", async () => {
      const stream = await startStream(HOST);
      await watch(stream, VIEWER);
      await watch(stream, OTHER);
      expect(await authorityUserIds(stream)).toEqual([VIEWER, OTHER]);

      // A block row alone (without blockUser's cleanup) must already cut the viewer off.
      await q(
        `insert into circles_app."userBlocks" ("blockerId","blockedId") values ($1,$2)`,
        [VIEWER, HOST],
      );
      expect(await authorityUserIds(stream)).toEqual([OTHER]);
    });

    it("refuses a viewer heartbeat once the viewer cannot see the host", async () => {
      const stream = await startStream(HOST);
      await watch(stream, VIEWER);
      const live = liveRouter.createCaller(ctx(VIEWER));
      await expect(
        live.heartbeat({ streamId: stream, generation: 1 }),
      ).resolves.toEqual({ success: true, hostGeneration: 1 });

      await q(
        `insert into circles_app."userBlocks" ("blockerId","blockedId") values ($1,$2)`,
        [HOST, VIEWER],
      );
      await expect(
        live.heartbeat({ streamId: stream, generation: 1 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  },
);
