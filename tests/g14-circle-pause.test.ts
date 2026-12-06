import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { readFileSync } from "node:fs";
import { Pool, type PoolClient } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import * as schema from "../drizzle/schema";
import * as liveSchema from "../drizzle/live-schema";
import * as safetySchema from "../drizzle/safety-schema";
import {
  assertCircleActivityAllowed,
  circleRuntimeInsertProjection,
} from "../server/circle-pause";

// Acquisition and postcommit external adapters only. All resource authorization,
// pause checks, SQL, transactions, upload claims and stream lifecycle are real.
const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
vi.mock("../server/livekit-rooms", () => ({
  closeLiveKitRoom: vi.fn(),
  shouldReconcileLiveKitRoom: () => false,
  removeLiveKitParticipant: vi.fn(),
}));
vi.mock("../server/live-realtime", () => ({ notifyLiveStreamEnded: vi.fn() }));
vi.mock("../server/realtime-bus", () => ({ publishRealtime: vi.fn() }));
vi.mock("../server/push-notifications", () => ({ notifyUserPush: vi.fn() }));
const { createPost, deletePost } = await import("../server/social-posts");
const { createComment, listCommentsPage } =
  await import("../server/social-comments");
const { getCircle } = await import("../server/social-circles-core");
const { updateCircleHome, getCircleHome } =
  await import("../server/social-circles-home");
const { handleLiveCreate, handleLiveHeartbeat } =
  await import("../server/live-handlers-lifecycle");
const { handleLiveJoin, handleLiveLeave, handleLiveSignal } =
  await import("../server/live-handlers-transport");
const { handleLiveSendChat, handleLiveReact, handleLiveRemoveChat } =
  await import("../server/live-handlers-chat");
const { endHostStreamAtomically } =
  await import("../server/live-service-locks");
const { endLiveStreamsInTransaction } =
  await import("../server/live-stream-ending");
const { requireDb } = await import("../server/require-db");

it("fails closed for unknown status without confusing optional DTO with authority", () => {
  expect(() => assertCircleActivityAllowed(false)).not.toThrow();
  expect(() => assertCircleActivityAllowed(true)).toThrow(/paused/);
  for (const value of [undefined, null, "false", 0, {}])
    expect(() => assertCircleActivityAllowed(value)).toThrow(/unavailable/);
});

it("keeps pause assertions out of reads/moderation/end/leave and before upload/lease writes", () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");
  const posts = read("../server/social-posts.ts");
  const create = posts.slice(
    posts.indexOf("export async function createPost("),
    posts.indexOf("type ReactionKind"),
  );
  expect(
    create.indexOf("assertCircleActivityAllowed(circle.paused)"),
  ).toBeLessThan(
    create.indexOf("const upload = await assertPostMediaTypeOwnership"),
  );
  const locks = read("../server/live-service-locks.ts");
  const ending = locks.slice(
    locks.indexOf("export async function endHostStreamAtomically"),
    locks.indexOf("export async function renewHostLeaseAtomically"),
  );
  expect(ending).not.toContain("assertCurrentLiveCircleActivity");
  const transport = read("../server/live-handlers-transport.ts");
  expect(
    transport.slice(
      transport.indexOf("export async function handleLiveLeave"),
      transport.indexOf("export async function handleLiveSignals"),
    ),
  ).not.toContain("assertCurrentLiveCircleActivity");
  expect(read("../server/social-circles-home.ts")).not.toContain(
    "assertCircleActivityAllowed",
  );
});

const socket = process.env.CIRCLES_G14_TEST_SOCKET;
if (socket && !/^\/tmp\/circles-schema-b22-g14\.[A-Za-z0-9_-]+$/.test(socket))
  throw new Error("G14 requires its exclusively owned local Unix socket");

describe.skipIf(!socket)(
  "G14 real source service SQL on disposable PG17.11 (not OAuth/native/provider proof)",
  () => {
    let pool: Pool;
    const clients = new Set<PoolClient>();
    const OWNER = 7401,
      MEMBER = 7402,
      MOD = 7403,
      ADMIN = 7404;
    const CIRCLE = 7410,
      OTHER = 7411,
      POST = 7420,
      GLOBAL = 7421,
      STREAM = 7430;
    const q = (text: string, values: unknown[] = []) =>
      pool.query(text, values);
    beforeAll(async () => {
      pool = new Pool({
        host: socket,
        port: 55561,
        user: "fixture_superuser",
        database: "postgres",
        max: 8,
        connectionTimeoutMillis: 2000,
        query_timeout: 6000,
        options: "-c statement_timeout=5000 -c lock_timeout=3000",
      });
      const identity = await q(
        "SELECT current_setting('data_directory') AS directory,current_setting('server_version') AS version,current_setting('listen_addresses') AS listen LIMIT 1",
      );
      expect(identity.rows[0]).toEqual({
        directory: `${socket}/data`,
        version: "17.11",
        listen: "",
      });
      const connect = async () => {
        const client = await pool.connect();
        clients.add(client);
        await client.query("SET ROLE circles_app_runtime");
        const release = client.release.bind(client);
        client.release = (destroy?: boolean) => {
          clients.delete(client);
          void client.query("RESET ROLE").then(
            () => release(destroy),
            () => release(true),
          );
        };
        return client;
      };
      const runtime = new Proxy(pool, {
        get(target, key) {
          if (key === "connect") return connect;
          if (key === "query")
            return async (text: string, values?: unknown[]) => {
              const client = await connect();
              try {
                return await client.query(text, values);
              } finally {
                client.release();
              }
            };
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      seam.db = drizzle(runtime, {
        schema: { ...schema, ...liveSchema, ...safetySchema },
      });
    });
    afterAll(async () => {
      seam.db = null;
      for (const client of clients) client.release(true);
      await pool?.end();
    });
    beforeEach(async () => {
      vi.unstubAllEnvs();
      await q(`DELETE FROM circles_app."liveSignals" WHERE "streamId" BETWEEN 7430 AND 7439; DELETE FROM circles_app."liveChat" WHERE "streamId" BETWEEN 7430 AND 7439; DELETE FROM circles_app."liveViewers" WHERE "streamId" BETWEEN 7430 AND 7439; DELETE FROM circles_app."liveViewerMutes" WHERE "streamId" BETWEEN 7430 AND 7439; DELETE FROM circles_app."activeHostLeases" WHERE "hostId" BETWEEN 7401 AND 7404; DELETE FROM circles_app.streams WHERE id BETWEEN 7430 AND 7439; DELETE FROM circles_app.circles WHERE "ownerId" BETWEEN 7401 AND 7404; DELETE FROM circles_app.posts WHERE id BETWEEN 7420 AND 7429; DELETE FROM circles_app.users WHERE id BETWEEN 7401 AND 7409;
INSERT INTO circles_app.users(id,"openId",name,role) VALUES(${OWNER},'g14-source-owner','Owner','user'),(${MEMBER},'g14-source-member','Member','user'),(${MOD},'g14-source-mod','Moderator','user'),(${ADMIN},'g14-source-admin','Admin','admin');
INSERT INTO circles_app."userAgeRecords"("userId","dateOfBirth",status,"verificationMethod","verificationStatus") SELECT id,'1990-01-01','accepted','self_declared','self_declared' FROM circles_app.users WHERE id BETWEEN 7401 AND 7404;
INSERT INTO circles_app.profiles("userId",name,handle,bio,avatar) SELECT id,name,'g14-'||id,'','' FROM circles_app.users WHERE id BETWEEN 7401 AND 7404;
INSERT INTO circles_app.circles(id,"ownerId",name,description,category,space,paused) VALUES(${CIRCLE},${OWNER},'Synthetic circle','Synthetic','fixture','adult',true),(${OTHER},${OWNER},'Other circle','Synthetic','fixture','adult',false);
INSERT INTO circles_app.memberships("circleId","userId",role) VALUES(${CIRCLE},${OWNER},'owner'),(${CIRCLE},${MEMBER},'member'),(${CIRCLE},${MOD},'moderator'),(${CIRCLE},${ADMIN},'member');
INSERT INTO circles_app.posts(id,"authorId","circleId",text,space) VALUES(${POST},${MEMBER},${CIRCLE},'Existing readable','adult'),(${GLOBAL},${MEMBER},NULL,'Global readable','adult');
INSERT INTO circles_app.comments("authorId","postId",text) VALUES(${MEMBER},${POST},'Existing comment');
INSERT INTO circles_app.streams(id,"hostId","circleId",title,status,"readyAt","lastHeartbeatAt") VALUES(${STREAM},${MEMBER},${CIRCLE},'Synthetic legacy live','live',now(),now());
INSERT INTO circles_app."activeHostLeases"("hostId","streamId","lastHeartbeatAt") VALUES(${MEMBER},${STREAM},now()) ON CONFLICT("hostId") DO UPDATE SET "streamId"=EXCLUDED."streamId","lastHeartbeatAt"=now();
INSERT INTO circles_app."liveViewers"("streamId","userId",generation) VALUES(${STREAM},${OWNER},1);
INSERT INTO circles_app."liveChat"("streamId","userId","userName",avatar,text) VALUES(${STREAM},${MEMBER},'Member','','existing line');`);
    });

    it.each([OWNER, MEMBER, MOD, ADMIN])(
      "denies posting and comments to every actor including %i without an admin bypass",
      async (actor) => {
        await expect(
          createPost(actor, {
            text: "new",
            mediaType: "text",
            circleId: CIRCLE,
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          createComment(actor, POST, "new comment"),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(
          (
            await q(
              `SELECT count(*)::int AS n FROM circles_app.posts WHERE "circleId"=${CIRCLE} LIMIT 1`,
            )
          ).rows[0].n,
        ).toBe(1);
        expect(
          (
            await q(
              `SELECT count(*)::int AS n FROM circles_app.comments WHERE "postId"=${POST} LIMIT 1`,
            )
          ).rows[0].n,
        ).toBe(1);
      },
    );

    it("denies publication and live thumbnail claims before touching an existing upload", async () => {
      const key = `social-encrypted/${MEMBER}/00000000-0000-4000-8000-000000007402.jpg.enc`;
      const media = `/media/${key}`;
      await q(
        'INSERT INTO circles_app."socialUploads"("userId","storageKey",url,"mimeType",bytes,space) VALUES($1,$2,$3,\'image/jpeg\',32,\'adult\')',
        [MEMBER, key, media],
      );
      await expect(
        createPost(MEMBER, {
          text: "paused upload",
          mediaType: "photo",
          media,
          circleId: CIRCLE,
          clientPublishId: "g14-paused-upload-claim",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        handleLiveCreate(
          { user: { id: MEMBER } },
          { title: "paused thumb", circleId: CIRCLE, thumbnail: media },
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(
        (
          await q(
            'SELECT "claimedAt" FROM circles_app."socialUploads" WHERE "storageKey"=$1 LIMIT 1',
            [key],
          )
        ).rows[0],
      ).toEqual({ claimedAt: null });
      expect(
        (
          await q(
            'SELECT count(*)::int AS n FROM circles_publish."postPublishReceipts" WHERE "actorId"=$1 AND "operationId"=\'g14-paused-upload-claim\' LIMIT 1',
            [MEMBER],
          )
        ).rows[0].n,
      ).toBe(0);
    });

    it("preserves authorized reads/home/global writes while G11 cleanup stays independently fail-closed for the new cohort", async () => {
      expect(await getCircle(MEMBER, CIRCLE)).toMatchObject({
        id: CIRCLE,
        paused: true,
        joined: true,
      });
      expect((await listCommentsPage(MEMBER, POST)).items[0].text).toBe(
        "Existing comment",
      );
      await updateCircleHome(OWNER, {
        circleId: CIRCLE,
        welcomeMessage: "kept governance",
        rules: ["human review"],
      });
      expect(await getCircleHome(MEMBER, CIRCLE)).toMatchObject({
        welcomeMessage: "kept governance",
      });
      expect(
        await createPost(MEMBER, { text: "global allowed", mediaType: "text" }),
      ).toMatchObject({ text: "global allowed" });
      expect(
        await createComment(MEMBER, GLOBAL, "global comment"),
      ).toMatchObject({ text: "global comment" });
      // New approved fields are not yet certified by the old exact G11 gate.
      // Do not mock readiness, weaken it, or mislabel this as cleanup acceptance.
      await expect(deletePost(MEMBER, POST)).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
        message: "Removed-content hold capability is incomplete or unavailable",
      });
    });

    it("denies live create/join/restart/chat/reaction/heartbeat/produce while preserving leave/end and moderation cleanup", async () => {
      for (const actor of [OWNER, MEMBER, MOD, ADMIN]) {
        await expect(
          handleLiveCreate(
            { user: { id: actor } },
            { title: "new live", circleId: CIRCLE },
          ),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          handleLiveJoin({ user: { id: actor } }, { streamId: STREAM }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          handleLiveSendChat(
            { user: { id: actor } },
            { streamId: STREAM, text: "new chat" },
          ),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          handleLiveReact({ user: { id: actor } }, { streamId: STREAM }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      await expect(
        handleLiveHeartbeat(
          { user: { id: MEMBER } },
          { streamId: STREAM, generation: 1 },
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        handleLiveSignal(
          { user: { id: MEMBER } },
          {
            streamId: STREAM,
            toId: OWNER,
            generation: 1,
            kind: "offer",
            payload: JSON.stringify({ type: "offer", sdp: "synthetic" }),
          },
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        handleLiveLeave(
          { user: { id: OWNER } },
          { streamId: STREAM, generation: 1 },
        ),
      ).resolves.toEqual({ success: true });
      const line = (
        await q(
          `SELECT id FROM circles_app."liveChat" WHERE "streamId"=${STREAM} LIMIT 1`,
        )
      ).rows[0].id;
      await expect(
        handleLiveRemoveChat(
          { user: { id: MOD } },
          { streamId: STREAM, chatId: line },
        ),
      ).resolves.toEqual({ success: true });
      const db = await requireDb();
      await expect(
        endHostStreamAtomically(db, MEMBER, STREAM, CIRCLE, 1),
      ).resolves.toBeUndefined();
    });

    it("source ending clears signals/releases only ended leases and never resurrects on unpause", async () => {
      await q(
        `INSERT INTO circles_app."liveSignals"("streamId","fromId",kind,payload) VALUES(${STREAM},${MEMBER},'join','synthetic')`,
      );
      const db = await requireDb();
      const notices = await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM circles_app.circles WHERE id=${CIRCLE} FOR UPDATE`,
        );
        return endLiveStreamsInTransaction(tx, [STREAM]);
      });
      expect(notices).toEqual([
        { streamId: STREAM, recipientIds: [MEMBER, OWNER] },
      ]);
      expect(
        (
          await q(
            `SELECT status,"endedAt" IS NOT NULL AS ended FROM circles_app.streams WHERE id=${STREAM} LIMIT 1`,
          )
        ).rows[0],
      ).toEqual({ status: "ended", ended: true });
      expect(
        (
          await q(
            `SELECT "streamId" FROM circles_app."activeHostLeases" WHERE "hostId"=${MEMBER} LIMIT 1`,
          )
        ).rows[0],
      ).toEqual({ streamId: null });
      await q(`UPDATE circles_app.circles SET paused=false WHERE id=${CIRCLE}`);
      await expect(
        handleLiveJoin({ user: { id: MEMBER } }, { streamId: STREAM }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        createPost(MEMBER, {
          text: "fresh after unpause",
          mediaType: "text",
          circleId: CIRCLE,
        }),
      ).resolves.toMatchObject({ text: "fresh after unpause" });
    });

    it("keeps the independent G06 global live admission gate effective", async () => {
      vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "true");
      await q(`UPDATE circles_app.circles SET paused=false WHERE id=${CIRCLE}`);
      await q(
        `UPDATE circles_admin.settings SET value=jsonb_set(value,'{liveStreamingEnabled}','false') WHERE singleton=true`,
      );
      try {
        await expect(
          handleLiveCreate(
            { user: { id: MEMBER } },
            { title: "globally disabled", circleId: CIRCLE },
          ),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          handleLiveJoin({ user: { id: MEMBER } }, { streamId: STREAM }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      } finally {
        await q(
          `UPDATE circles_admin.settings SET value=jsonb_set(value,'{liveStreamingEnabled}','true') WHERE singleton=true`,
        );
      }
    });

    it("typed runtime circle INSERT excludes paused rather than widening field ACL", async () => {
      const target = circleRuntimeInsertProjection();
      const db = drizzle(pool);
      const statement = db
        .insert(target)
        .values({
          ownerId: OWNER,
          name: "projection",
          description: "synthetic",
          category: "fixture",
          privacy: "public",
          image: "",
          color: "#ED604A",
          space: "adult",
        })
        .returning({ id: target.id });
      expect(statement.toSQL().sql).not.toContain('"paused"');
      const client = await pool.connect();
      try {
        await client.query("SET ROLE circles_app_runtime");
        const query = statement.toSQL();
        const result = await client.query(query.sql, query.params);
        expect(
          (
            await q(
              "SELECT paused FROM circles_app.circles WHERE id=$1 LIMIT 1",
              [result.rows[0].id],
            )
          ).rows[0],
        ).toEqual({ paused: false });
      } finally {
        await client.query("RESET ROLE");
        client.release();
      }
    });

    it("rechecks pause after waiting for the source parent, not a stale cached DTO", async () => {
      await q(`UPDATE circles_app.circles SET paused=false WHERE id=${CIRCLE}`);
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query(
          `UPDATE circles_app.circles SET paused=true WHERE id=${CIRCLE}`,
        );
        const posting = createPost(MEMBER, {
          text: "race",
          mediaType: "text",
          circleId: CIRCLE,
        });
        const observed = posting.then(
          () => "unexpected success",
          (error) => error,
        );
        const deadline = Date.now() + 2000;
        let waiting = false;
        while (Date.now() < deadline) {
          const row = await q(
            "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%circles_app%circles%for update%') AS waiting LIMIT 1",
          );
          if (row.rows[0].waiting) {
            waiting = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(waiting).toBe(true);
        await holder.query("COMMIT");
        expect(await observed).toMatchObject({ code: "FORBIDDEN" });
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    });
  },
);
