import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { createServer } from "node:net";
import { basename, join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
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
  serializeLiveSessionDescription,
  withLiveOfferEpoch,
} from "../lib/live-ice";
import {
  LIVE_SIGNAL_TTL_MS,
  MAX_LIVE_SIGNALS_PER_STREAM,
  liveRouter,
} from "../server/live-router";
import { TokenVerifier } from "livekit-server-sdk";
import { loadLiveKitConfiguration } from "../server/livekit-config";
import * as liveKitRooms from "../server/livekit-rooms";
import { applyLiveKitParticipantLeft } from "../server/livekit-webhook";
import { drainLiveCleanup } from "../server/live-cleanup";
import type { CirclesDatabase } from "../server/db";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  // When set, the server selects the LiveKit SFU transport with this cap.
  sfuViewerLimit: null as string | null,
  liveKitParticipantConnected: false,
}));
vi.mock("../server/db", () => ({ getDb: mocks.getDb }));
vi.mock("../server/live-transport", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../server/live-transport")>();
  return {
    ...actual,
    loadLiveMediaTransport: () =>
      mocks.sfuViewerLimit === null
        ? actual.loadLiveMediaTransport({ NODE_ENV: "test" })
        : actual.loadLiveMediaTransport({
            LIVEKIT_URL: "ws://127.0.0.1:7880",
            LIVEKIT_API_KEY: "devkey",
            LIVEKIT_API_SECRET: "synthetic-dev-only",
            LIVE_SFU_VIEWER_LIMIT: mocks.sfuViewerLimit,
          }),
  };
});
// RoomService calls are recorded; no SFU process is required.
vi.mock("../server/livekit-rooms", async (original) => ({
  ...(await original<typeof import("../server/livekit-rooms")>()),
  executeLiveKitCleanup: vi.fn(async () => undefined),
  listLiveKitParticipants: vi.fn(async () => []),
  closeLiveKitRoom: vi.fn(async () => undefined),
  removeLiveKitParticipant: vi.fn(async () => undefined),
  reconcileLiveKitRoom: vi.fn(async () => []),
  shouldReconcileLiveKitRoom: vi.fn(() => true),
  isLiveKitParticipantConnected: vi.fn(
    async () => mocks.liveKitParticipantConnected,
  ),
}));
vi.mock("../server/turn-config", () => ({
  createTurnIceConfiguration: () => null,
  loadTurnConfiguration: () => null,
  TurnConfigurationError: class extends Error {},
}));
// No provider/profile work is required by these join/leave/signal/relay paths.
vi.mock("../server/social-service", () => ({
  assertCircleCoverImageOwnership: vi.fn(),
  getCircleContentAccessForProtectedRead: vi.fn(),
  getDisplayProfileWithDb: vi.fn(),
  getProfile: vi.fn(),
}));

const enabled = process.env.CIRCLES_REMEDIATION11_LIVE_PG16 === "1";
const fixtureRoot = process.env.CIRCLES_REMEDIATION11_LIVE_PG16_DIR;
// Hosted CI has PostgreSQL 16 at this path; CIRCLES_PG16_BIN lets a local run
// point at any 16 install (matching the sibling fixtures), instead of silently
// skipping because the binary is somewhere else.
const bin = process.env.CIRCLES_PG16_BIN || "/usr/lib/postgresql/16/bin";
const fixtureUser = "circles_remediation11_live";
let pool: Pool | undefined;
let dataDir: string | undefined;
let fixtureStarted = false;

function run(binary: string, args: string[]) {
  if (!fixtureRoot) throw new Error("Missing self-owned fixture root");
  const result = spawnSync(join(bin, binary), args, {
    env: {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: join(fixtureRoot, "home"),
      TMPDIR: join(fixtureRoot, "tmp"),
      LANG: "C.UTF-8",
      NODE_ENV: "test",
    },
    timeout: 15_000,
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(
      `Private PG16 ${binary} failed (exit ${result.status}; ${result.error?.name ?? "no spawn error"})`,
    );
  return result.stdout;
}
async function unusedLoopbackPort(): Promise<number> {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string")
        return reject(new Error("No fixture port"));
      const port = address.port;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}
async function stopFixture() {
  const endingPool = pool;
  pool = undefined;
  await endingPool?.end();
  if (dataDir && existsSync(join(dataDir, "postmaster.pid"))) {
    run("pg_ctl", ["-D", dataDir, "-m", "immediate", "-w", "stop"]);
  }
  fixtureStarted = false;
}
function caller(id: number) {
  // Synthetic, test-only context: this is not durable-session/OAuth evidence.
  return liveRouter.createCaller({ user: { id }, req: {}, res: {} } as never);
}
function database(): Pool {
  if (!pool || !fixtureStarted) throw new Error("Private fixture is not ready");
  return pool;
}
const offer = JSON.stringify(
  withLiveOfferEpoch(
    serializeLiveSessionDescription({
      type: "offer",
      sdp: "v=0\r\nsynthetic-offer",
    }),
    1,
  ),
);
const answer = JSON.stringify(
  withLiveOfferEpoch(
    serializeLiveSessionDescription({
      type: "answer",
      sdp: "v=0\r\nsynthetic-answer",
    }),
    1,
  ),
);

describe.skipIf(!enabled)(
  "LIVE-04 actual router / self-owned disposable PG16 (opt-in)",
  () => {
    beforeAll(async () => {
      // Never accept a remote URL, inherited app credentials, or an existing DB.
      for (const key of Object.keys(process.env)) {
        if (
          /^(?:PG(?:HOST|PORT|USER|PASSWORD|DATABASE|SERVICE)|.*(?:DATABASE_URL|SECRET|TOKEN|PASSWORD|API_KEY))$/i.test(
            key,
          ) &&
          process.env[key]
        ) {
          throw new Error(
            "Credential-bearing environment is forbidden for the fixture",
          );
        }
      }
      if (
        !fixtureRoot ||
        !/^live-pg16-fixture\.[A-Za-z0-9]+$/.test(basename(fixtureRoot)) ||
        realpathSync(fixtureRoot) !== fixtureRoot ||
        lstatSync(fixtureRoot).isSymbolicLink() ||
        (lstatSync(fixtureRoot).mode & 0o077) !== 0
      ) {
        throw new Error(
          "Expected a newly-created private, named fixture directory",
        );
      }
      dataDir = join(fixtureRoot, "data");
      if (existsSync(dataDir))
        throw new Error("Refusing an existing database fixture");
      mkdirSync(join(fixtureRoot, "home"), { mode: 0o700 });
      mkdirSync(join(fixtureRoot, "tmp"), { mode: 0o700 });
      expect(run("postgres", ["--version"])).toMatch(
        /^postgres \(PostgreSQL\) 16\./,
      );
      run("initdb", [
        "-D",
        dataDir,
        "-U",
        fixtureUser,
        "--auth=trust",
        "--no-locale",
        "-E",
        "UTF8",
      ]);
      const port = await unusedLoopbackPort();
      if (port === 3000 || port === 8081)
        throw new Error("Forbidden service port");
      try {
        run("pg_ctl", [
          "-D",
          dataDir,
          "-l",
          join(fixtureRoot, "postgres.log"),
          "-w",
          "start",
          "-o",
          `-h 127.0.0.1 -p ${port} -c unix_socket_directories='' -c fsync=off -c shared_buffers=16MB -c max_connections=10`,
        ]);
        pool = new Pool({
          host: "127.0.0.1",
          port,
          database: "postgres",
          user: fixtureUser,
          max: 2,
          connectionTimeoutMillis: 5000,
          statement_timeout: 5000,
          idleTimeoutMillis: 1000,
        });
        const identity = await pool.query(
          "select current_user as actor, current_database() as database, host(inet_server_addr()) as address, current_setting('data_directory') as directory",
        );
        expect(identity.rows[0]).toEqual({
          actor: fixtureUser,
          database: "postgres",
          address: "127.0.0.1",
          directory: dataDir,
        });
        fixtureStarted = true;
        mocks.getDb.mockResolvedValue(drizzle(pool));
        // Minimal source-matching live table/enum fixture, not a production
        // migration, deployed-schema, grant/RLS, social-FK or capacity drill.
        await pool.query(`
        CREATE SCHEMA circles_app;
        CREATE TYPE circles_app.stream_status AS ENUM ('live', 'ended');
        CREATE TYPE circles_app.live_signal_kind AS ENUM ('join', 'offer', 'answer', 'ice', 'leave');
        CREATE TABLE circles_app.streams (
          id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          "hostId" integer NOT NULL, title varchar(160) NOT NULL, "circleId" integer,
          thumbnail varchar(2048) NOT NULL DEFAULT '', status circles_app.stream_status NOT NULL DEFAULT 'live',
          "readyAt" timestamptz, "lastHeartbeatAt" timestamptz NOT NULL DEFAULT now(),
          "hostGeneration" integer NOT NULL DEFAULT 1, "createdAt" timestamptz NOT NULL DEFAULT now(), "endedAt" timestamptz
        );
        CREATE TABLE circles_app."activeHostLeases" ("hostId" integer PRIMARY KEY, "streamId" integer, "lastHeartbeatAt" timestamptz);
        CREATE TABLE circles_app."liveViewers" (
          "streamId" integer NOT NULL, "userId" integer NOT NULL, "joinedAt" timestamptz NOT NULL DEFAULT now(),
          "lastSeenAt" timestamptz NOT NULL DEFAULT now(), generation integer NOT NULL DEFAULT 1,
          "leftAt" timestamptz, PRIMARY KEY ("streamId", "userId")
        );
        CREATE TABLE circles_app."liveSignals" (
          id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, "streamId" integer NOT NULL,
          "fromId" integer NOT NULL, "toId" integer, kind circles_app.live_signal_kind NOT NULL,
          "fromGeneration" integer NOT NULL DEFAULT 1, "toGeneration" integer NOT NULL DEFAULT 1,
          payload text NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE circles_app.circles (
          id integer PRIMARY KEY, privacy text NOT NULL, space varchar(8) NOT NULL DEFAULT 'adult',
          "ownerId" integer
        );
        CREATE TABLE circles_app.memberships (id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, "circleId" integer NOT NULL, "userId" integer NOT NULL, role text NOT NULL, UNIQUE ("circleId", "userId"));
        CREATE TABLE circles_app."accountSuspensions" (
          "userId" integer PRIMARY KEY,
          reason varchar(500) NOT NULL,
          "suspendedBy" integer,
          "createdAt" timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE circles_app."userAgeRecords" (
          "userId" integer PRIMARY KEY,
          "dateOfBirth" date,
          status varchar(24) NOT NULL,
          "verificationMethod" varchar(32) NOT NULL,
          "verificationStatus" varchar(16) NOT NULL,
          "declaredAt" timestamptz NOT NULL DEFAULT now(),
          "emailHash" char(64)
        );
        CREATE TABLE circles_app."userBlocks" (
          id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          "blockerId" integer NOT NULL,
          "blockedId" integer NOT NULL,
          "createdAt" timestamptz NOT NULL DEFAULT now(),
          UNIQUE ("blockerId", "blockedId")
        );
        CREATE TABLE circles_app."contentTakedowns" (
          id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          "targetType" varchar(32) NOT NULL,
          "targetId" integer NOT NULL,
          "createdAt" timestamptz NOT NULL DEFAULT now()
        );
      `);
        // Actual guarded 0063 on this self-owned reduced fixture, not full-chain proof.
        await pool.query(
          "CREATE ROLE postgres SUPERUSER; CREATE ROLE circles_app_runtime; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;",
        );
        const owner = await pool.connect();
        try {
          await owner.query(
            "SET SESSION AUTHORIZATION postgres; SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';",
          );
          await owner.query(
            readFileSync(
              "operations/migrations/0063_circles_live_cleanup.sql",
              "utf8",
            ),
          );
        } finally {
          await owner.query("RESET SESSION AUTHORIZATION");
          owner.release();
        }
      } catch (error) {
        await stopFixture();
        throw error;
      }
    }, 30_000);

    afterAll(async () => {
      await stopFixture();
    }, 20_000);
    beforeEach(async () => {
      mocks.sfuViewerLimit = null;
      mocks.liveKitParticipantConnected = false;
      vi.mocked(liveKitRooms.closeLiveKitRoom).mockClear();
      vi.mocked(liveKitRooms.removeLiveKitParticipant).mockClear();
      vi.mocked(liveKitRooms.reconcileLiveKitRoom).mockClear();
      vi.mocked(liveKitRooms.executeLiveKitCleanup).mockClear();
      await database().query(`
      TRUNCATE circles_app.streams, circles_app."activeHostLeases", circles_app."liveViewers", circles_app."liveSignals", circles_app.circles, circles_app.memberships, circles_app."userAgeRecords", circles_app."liveCleanupJobs" RESTART IDENTITY;
      INSERT INTO circles_app.circles (id, privacy, space, "ownerId") VALUES (1, 'private', 'adult', 10);
      INSERT INTO circles_app.memberships ("circleId", "userId", role) VALUES (1, 10, 'owner'), (1, 20, 'member');
      INSERT INTO circles_app.memberships ("circleId", "userId", role) SELECT 1, actor, 'member' FROM generate_series(1000, 1700) AS actor;
      INSERT INTO circles_app."userAgeRecords" ("userId", "dateOfBirth", status, "verificationMethod", "verificationStatus")
        VALUES (10, '2000-01-01', 'accepted', 'self_declared', 'self_declared'),
               (20, '2000-01-01', 'accepted', 'self_declared', 'self_declared');
      INSERT INTO circles_app."userAgeRecords" ("userId", "dateOfBirth", status, "verificationMethod", "verificationStatus")
        SELECT actor, '2000-01-01', 'accepted', 'self_declared', 'self_declared' FROM generate_series(1000, 1700) AS actor;
      INSERT INTO circles_app.streams (id, "hostId", title, "circleId", "readyAt") VALUES (71, 10, 'Private synthetic live', 1, now());
      INSERT INTO circles_app."activeHostLeases" VALUES (10, 71, now());
    `);
    });

    it("keeps a continuing private host negotiable after 600 distinct viewer joins/leaves, with at most two active viewers and one leave wakeup", async () => {
      const current = await caller(20).join({ streamId: 71 });
      for (let actor = 1000; actor < 1600; actor++) {
        const joined = await caller(actor).join({ streamId: 71 });
        expect(joined.hostGeneration).toBe(1);
        const active = await database().query(
          'select count(*)::int as total from circles_app."liveViewers" where "leftAt" is null',
        );
        expect(active.rows[0].total).toBe(2);
        await caller(actor).leave({
          streamId: 71,
          generation: joined.generation,
        });
        if (actor % 25 === 0)
          await caller(10).heartbeat({ streamId: 71, generation: 1 });
      }
      const counts = await database().query(
        'select kind::text, count(*)::int as total from circles_app."liveSignals" group by kind',
      );
      expect(counts.rows).toEqual(
        expect.arrayContaining([
          { kind: "join", total: 1 },
          { kind: "leave", total: 1 },
        ]),
      );
      expect(counts.rows).toHaveLength(2);
      await expect(
        caller(10).signal({
          streamId: 71,
          toId: 20,
          generation: 1,
          kind: "offer",
          payload: offer,
        }),
      ).resolves.toEqual({ success: true });
      await expect(
        caller(20).signal({
          streamId: 71,
          toId: 10,
          generation: current.generation,
          kind: "answer",
          payload: answer,
        }),
      ).resolves.toEqual({ success: true });
      await expect(
        caller(20).relay({ streamId: 71, generation: current.generation }),
      ).resolves.toEqual({ ice: null });
    }, 90_000);

    it("purges legacy expired leave/SDP rows but preserves an aged current join marker used by both signal and relay", async () => {
      const current = await caller(20).join({ streamId: 71 });
      await database().query(`
      UPDATE circles_app."liveSignals" SET "createdAt" = now() - interval '5 minutes';
      INSERT INTO circles_app."liveSignals" ("streamId", "fromId", "toId", kind, payload, "createdAt")
        SELECT 71, actor, 10, 'leave', '{}', now() - interval '5 minutes' FROM generate_series(1000, 1700) actor;
      INSERT INTO circles_app."liveSignals" ("streamId", "fromId", "toId", kind, payload, "createdAt") VALUES (71, 10, 20, 'offer', '{}', now() - interval '5 minutes');
    `);
      expect(LIVE_SIGNAL_TTL_MS).toBe(120_000);
      await caller(10).signals({ streamId: 71, generation: 1 });
      const remaining = await database().query(
        'select kind::text, "fromId", "fromGeneration", "toGeneration" from circles_app."liveSignals" order by id',
      );
      expect(remaining.rows).toEqual([
        {
          kind: "join",
          fromId: 20,
          fromGeneration: current.generation,
          toGeneration: 1,
        },
      ]);
      await expect(
        caller(20).relay({ streamId: 71, generation: current.generation }),
      ).resolves.toEqual({ ice: null });
      await expect(
        caller(20).signal({
          streamId: 71,
          toId: 10,
          generation: current.generation,
          kind: "answer",
          payload: answer,
        }),
      ).resolves.toEqual({ success: true });
    });

    it("segregates recent legacy notifications from all negotiation quota counters without expiring current join authority", async () => {
      const current = await caller(20).join({ streamId: 71 });
      await database().query(`
        INSERT INTO circles_app."liveSignals" ("streamId", "fromId", "toId", kind, payload)
          SELECT 71, 10, 20, 'leave', '{}' FROM generate_series(1, 600);
      `);
      await expect(
        caller(10).signal({
          streamId: 71,
          toId: 20,
          generation: 1,
          kind: "offer",
          payload: offer,
        }),
      ).resolves.toEqual({ success: true });
      await expect(
        caller(20).relay({ streamId: 71, generation: current.generation }),
      ).resolves.toEqual({ ice: null });
      const notifications = await database().query(
        "select count(*)::int as total from circles_app.\"liveSignals\" where kind = 'leave'",
      );
      expect(notifications.rows[0].total).toBe(600);
    });

    it.each([
      {
        kind: "stream",
        total: MAX_LIVE_SIGNALS_PER_STREAM,
        actor: 1000,
        seconds: 20,
      },
      { kind: "participant", total: 128, actor: 10, seconds: 20 },
      { kind: "burst", total: 48, actor: 10, seconds: 0 },
    ])(
      "preserves the $kind negotiation quota even when notification accounting is segregated",
      async ({ total, actor, seconds }) => {
        await caller(20).join({ streamId: 71 });
        await database().query(
          'insert into circles_app."liveSignals" ("streamId", "fromId", "toId", kind, payload, "createdAt") select 71, $1, 20, \'ice\', \'{}\', now() - ($2::int * interval \'1 second\') from generate_series(1, $3::int)',
          [actor, seconds, total],
        );
        await expect(
          caller(10).signal({
            streamId: 71,
            toId: 20,
            generation: 1,
            kind: "offer",
            payload: offer,
          }),
        ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
      },
    );

    it("does not tell a non-member that a private live room exists", async () => {
      await database().query(
        `insert into circles_app."userAgeRecords" ("userId", "dateOfBirth", status, "verificationMethod", "verificationStatus")
         values (30, '2000-01-01', 'accepted', 'self_declared', 'self_declared')`,
      );
      await expect(caller(30).join({ streamId: 71 })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });

    it("rejects stale generations and private-member denial without disturbing the current join authority", async () => {
      const prior = await caller(20).join({ streamId: 71 });
      const current = await caller(20).join({ streamId: 71 });
      expect(current.generation).toBe(prior.generation + 1);
      await expect(
        caller(20).leave({ streamId: 71, generation: prior.generation }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller(20).relay({ streamId: 71, generation: prior.generation }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller(20).signal({
          streamId: 71,
          toId: 10,
          generation: prior.generation,
          kind: "answer",
          payload: answer,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller(20).relay({ streamId: 71, generation: current.generation }),
      ).resolves.toEqual({ ice: null });
      await database().query(
        'delete from circles_app.memberships where "circleId" = 1 and "userId" = 20',
      );
      await expect(
        caller(20).relay({ streamId: 71, generation: current.generation }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(20).signal({
          streamId: 71,
          toId: 10,
          generation: current.generation,
          kind: "answer",
          payload: answer,
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      const marker = await database().query(
        'select "fromGeneration" from circles_app."liveSignals" where kind = \'join\' and "fromId" = 20',
      );
      expect(marker.rows).toEqual([{ fromGeneration: current.generation }]);
    });
    describe("LiveKit SFU transport", () => {
      const sfuConfig = () =>
        loadLiveKitConfiguration({
          LIVEKIT_URL: "ws://127.0.0.1:7880",
          LIVEKIT_API_KEY: "devkey",
          LIVEKIT_API_SECRET: "synthetic-dev-only",
        })!;
      const verifier = new TokenVerifier("devkey", "synthetic-dev-only");

      it("mints subscribe-only viewer tokens beyond the P2P cap, without P2P signalling", async () => {
        mocks.sfuViewerLimit = "6";
        const joins = [];
        for (const actor of [20, 1000, 1001, 1002, 1003, 1004]) {
          joins.push(await caller(actor).join({ streamId: 71 }));
        }
        for (const [index, joined] of joins.entries()) {
          expect(joined.transport).toBe("sfu");
          expect(joined.ice).toBeNull();
          expect(joined.sfu).toMatchObject({
            url: "ws://127.0.0.1:7880",
            room: "circles-live-71-g1",
            hostIdentity: "circles-host-71-10-1",
          });
          const claims = await verifier.verify(joined.sfu!.token);
          expect(claims.sub).toBe(
            `circles-viewer-71-${[20, 1000, 1001, 1002, 1003, 1004][index]}-${joined.generation}`,
          );
          expect(claims.video).toMatchObject({
            room: "circles-live-71-g1",
            canPublish: false,
            canSubscribe: true,
            canPublishData: false,
          });
          expect(claims.attributes?.["circles.generation"]).toBe(
            String(joined.generation),
          );
        }
        await expect(caller(1005).join({ streamId: 71 })).rejects.toMatchObject(
          { code: "CONFLICT" },
        );
        // SFU joins never write P2P negotiation rows.
        const signals = await database().query(
          'select count(*)::int as total from circles_app."liveSignals"',
        );
        expect(signals.rows[0].total).toBe(0);
        await expect(
          caller(20).relay({ streamId: 71, generation: joins[0]!.generation }),
        ).rejects.toMatchObject({ code: "CONFLICT" });
      });

      it("keeps circle authorization: a non-member receives no SFU token", async () => {
        mocks.sfuViewerLimit = "200";
        await database().query(
          `INSERT INTO circles_app."userAgeRecords" ("userId", "dateOfBirth", status, "verificationMethod", "verificationStatus") VALUES (99, '2000-01-01', 'accepted', 'self_declared', 'self_declared')`,
        );
        // Same privacy rule as the P2P join: a non-member cannot confirm the private room exists.
        await expect(caller(99).join({ streamId: 71 })).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
      });

      it("gives only the host a publish grant and removes SFU participants on leave/end", async () => {
        mocks.sfuViewerLimit = "200";
        const host = await caller(10).join({ streamId: 71 });
        const hostClaims = await verifier.verify(host.sfu!.token);
        expect(hostClaims.sub).toBe(`circles-host-71-10-${host.generation}`);
        expect(hostClaims.video).toMatchObject({
          canPublish: true,
          canSubscribe: false,
        });
        expect(hostClaims.attributes?.["circles.role"]).toBe("host");

        const viewer = await caller(20).join({ streamId: 71 });
        await caller(20).leave({ streamId: 71, generation: viewer.generation });
        await drainLiveCleanup(
          drizzle(database()) as unknown as CirclesDatabase,
          { configuration: sfuConfig() },
        );
        expect(liveKitRooms.executeLiveKitCleanup).toHaveBeenCalledWith(
          expect.objectContaining({ apiKey: "devkey" }),
          expect.objectContaining({
            room: `circles-live-71-g${host.generation}`,
            identity: `circles-viewer-71-20-${viewer.generation}`,
          }),
        );
        await caller(10).end({ streamId: 71, generation: host.generation });
        await drainLiveCleanup(
          drizzle(database()) as unknown as CirclesDatabase,
          { configuration: sfuConfig() },
        );
        expect(liveKitRooms.executeLiveKitCleanup).toHaveBeenCalledWith(
          expect.objectContaining({ apiKey: "devkey" }),
          expect.objectContaining({
            room: `circles-live-71-g${host.generation}`,
            identity: null,
          }),
        );
      });

      it("applies verified webhook departures by generation only", async () => {
        mocks.sfuViewerLimit = "200";
        const db = drizzle(database()) as unknown as CirclesDatabase;
        const prior = await caller(20).join({ streamId: 71 });
        const current = await caller(20).join({ streamId: 71 });
        await expect(
          applyLiveKitParticipantLeft(
            db,
            {
              streamId: 71,
              userId: 20,
              role: "viewer",
              generation: prior.generation,
              hostGeneration: prior.hostGeneration,
            },
            sfuConfig(),
          ),
        ).resolves.toBe("stale");
        mocks.liveKitParticipantConnected = true;
        await expect(
          applyLiveKitParticipantLeft(
            db,
            {
              streamId: 71,
              userId: 20,
              role: "viewer",
              generation: current.generation,
              hostGeneration: current.hostGeneration,
            },
            sfuConfig(),
          ),
        ).resolves.toBe("stale");
        mocks.liveKitParticipantConnected = false;
        await expect(
          applyLiveKitParticipantLeft(
            db,
            {
              streamId: 71,
              userId: 20,
              role: "viewer",
              generation: current.generation,
              hostGeneration: current.hostGeneration,
            },
            sfuConfig(),
          ),
        ).resolves.toBe("viewer-left");
        const viewer = await database().query(
          'select "leftAt" is not null as left from circles_app."liveViewers" where "userId" = 20',
        );
        expect(viewer.rows).toEqual([{ left: true }]);

        // A replaced host generation cannot end the stream; the current one does.
        await expect(
          applyLiveKitParticipantLeft(
            db,
            {
              streamId: 71,
              userId: 10,
              role: "host",
              generation: 0,
              hostGeneration: 1,
            },
            sfuConfig(),
          ),
        ).resolves.toBe("stale");
        await expect(
          applyLiveKitParticipantLeft(
            db,
            {
              streamId: 71,
              userId: 10,
              role: "viewer",
              generation: 1,
              hostGeneration: 1,
            },
            sfuConfig(),
          ),
        ).resolves.toBe("stale");
        await expect(
          applyLiveKitParticipantLeft(
            db,
            {
              streamId: 71,
              userId: 10,
              role: "host",
              generation: 1,
              hostGeneration: 1,
            },
            sfuConfig(),
          ),
        ).resolves.toBe("host-ended");
        const stream = await database().query(
          "select status::text from circles_app.streams where id = 71",
        );
        expect(stream.rows).toEqual([{ status: "ended" }]);
        await drainLiveCleanup(
          drizzle(database()) as unknown as CirclesDatabase,
          { configuration: sfuConfig() },
        );
        expect(liveKitRooms.executeLiveKitCleanup).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            room: "circles-live-71-g1",
            identity: null,
          }),
        );
      });
    });
  },
);
