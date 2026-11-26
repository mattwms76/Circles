import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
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

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../server/db", () => ({ getDb: mocks.getDb }));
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
const bin = "/usr/lib/postgresql/16/bin";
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
          `-h 127.0.0.1 -p ${port} -k ${join(fixtureRoot, "tmp")} -c fsync=off -c shared_buffers=16MB -c max_connections=10`,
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
      } catch (error) {
        await stopFixture();
        throw error;
      }
    }, 30_000);

    afterAll(async () => {
      await stopFixture();
    }, 20_000);
    beforeEach(async () => {
      await database().query(`
      TRUNCATE circles_app.streams, circles_app."activeHostLeases", circles_app."liveViewers", circles_app."liveSignals", circles_app.circles, circles_app.memberships, circles_app."userAgeRecords" RESTART IDENTITY;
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
  },
);
