import { readFileSync, writeFileSync } from "node:fs";
import express from "express";
import { Pool, type PoolClient } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../drizzle/schema";
import * as liveSchema from "../drizzle/live-schema";
import * as safetySchema from "../drizzle/safety-schema";
import { expect, it, vi } from "vitest";

// New dedicated service-equivalent HTTP harness, NOT the shipped app tRPC router.
// Identity and database acquisition are harness-only seams. Current app service
// functions perform all SQL/resource/pause checks using the actual runtime role.
// Only post-commit external provider/realtime/push adapters are synthetic.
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
const { createPost, reportPost, deletePost } =
  await import("../server/social-posts");
const { createComment, listCommentsPage } =
  await import("../server/social-comments");
const { getCircle } = await import("../server/social-circles-core");
const { getCircleHome, updateCircleHome } =
  await import("../server/social-circles-home");
const { listModerationCases, getModerationCaseDetail } =
  await import("../server/moderation-service");
const { getProfile, updateProfile } = await import("../server/social-profiles");
const { handleLiveCreate, handleLiveHeartbeat } =
  await import("../server/live-handlers-lifecycle");
const { handleLiveJoin, handleLiveLeave, handleLiveSignal } =
  await import("../server/live-handlers-transport");
const { handleLiveSendChat, handleLiveReact, handleLiveRemoveChat } =
  await import("../server/live-handlers-chat");
const { endHostStreamAtomically } =
  await import("../server/live-service-locks");
const { requireDb } = await import("../server/require-db");
const { APPROVED_PRODUCTS_READINESS_SQL } =
  await import("../server/_core/approved-products-operations-contract");

type Check = { label: string; passed: boolean; error?: string };
it("continues approved Admin source state through actual app services over isolated HTTP", async () => {
  const socket = process.env.CIRCLES_APPROVED_HTTP_SOCKET,
    output = process.env.CIRCLES_APPROVED_HTTP_OUTPUT;
  if (
    !socket?.startsWith("/tmp/circles-schema-b22-central.") ||
    !output?.startsWith("/home/ubuntu/circles-approved-products/parent-http/")
  )
    throw new Error("Owned approved fixture required");
  if (
    readFileSync(`${socket}/.schema-owned`, "utf8").trim() !==
    process.env.CIRCLES_APPROVED_HTTP_OWNER_PID
  )
    throw new Error("Owned marker mismatch");
  const fields = readFileSync(`${socket}/data/postmaster.pid`, "utf8").split(
    "\n",
  );
  if (!/^\d+$/.test(fields[0]) || fields[1] !== `${socket}/data`)
    throw new Error("Owned PID/data mismatch");
  const options = {
    host: socket,
    port: 55561,
    database: "postgres",
    connectionTimeoutMillis: 3000,
    statement_timeout: 8000,
    lock_timeout: 5000,
    idle_in_transaction_session_timeout: 12000,
  };
  const owner = new Pool({ ...options, user: "postgres", max: 3 });
  const pool = new Pool({ ...options, user: "postgres", max: 6 });
  const inspector = new Pool({ ...options, user: "fixture_superuser", max: 1 });
  const clients = new Set<PoolClient>();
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
  let server: ReturnType<express.Express["listen"]> | undefined;
  const checks: Check[] = [],
    openBoundaries: string[] = [];
  let httpRequests = 0;
  const check = async (label: string, work: () => Promise<void>) => {
    try {
      await work();
      checks.push({ label, passed: true });
      console.log(`PASS ${label}`);
    } catch (error) {
      checks.push({
        label,
        passed: false,
        error: error instanceof Error ? error.message : String(error),
      });
      console.log(`FAIL ${label}`);
    }
  };
  const q = (text: string, values: unknown[] = []) => owner.query(text, values);
  try {
    const facts = await inspector.query(
      "SELECT current_setting('data_directory') AS data,current_setting('listen_addresses') AS listen,current_setting('server_version') AS version LIMIT 1",
    );
    expect(facts.rows[0]).toEqual({
      data: `${socket}/data`,
      listen: "",
      version: "17.11",
    });
    await q(
      `INSERT INTO circles_app.profiles("userId",name,handle,bio,avatar) SELECT id,name,'approved-http-'||id,'','' FROM circles_app.users WHERE id BETWEEN 1 AND 6 ON CONFLICT ("userId") DO NOTHING`,
    );
    expect(
      (await q("SELECT paused FROM circles_app.circles WHERE id=10 LIMIT 1"))
        .rows[0].paused,
    ).toBe(true);
    const app = express();
    app.use(express.json({ limit: "64kb" }));
    app.post("/owned-service/:operation", async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      const userId = Number(req.get("x-owned-fixture-user"));
      if (
        ![1, 2, 3, 4, 5, 6].includes(userId) ||
        req.get("x-owned-fixture-auth") !== "synthetic"
      ) {
        res.status(401).json({ error: "owned fixture auth required" });
        return;
      }
      const input = req.body;
      try {
        let result: unknown;
        switch (req.params.operation) {
          case "post":
            result = await createPost(userId, input);
            break;
          case "comment":
            result = await createComment(userId, input.postId, input.text);
            break;
          case "report":
            result = await reportPost(userId, input.postId, input.reason);
            break;
          case "delete":
            result = await deletePost(userId, input.postId);
            break;
          case "comments":
            result = await listCommentsPage(userId, input.postId);
            break;
          case "circle":
            result = await getCircle(userId, input.circleId);
            break;
          case "home":
            result = await getCircleHome(userId, input.circleId);
            break;
          case "home-update":
            result = await updateCircleHome(userId, input);
            break;
          case "moderation":
            result = await listModerationCases(userId, input);
            break;
          case "detail":
            result = await getModerationCaseDetail(userId, input);
            break;
          case "profile":
            result = await getProfile(userId);
            break;
          case "profile-update":
            result = await updateProfile(userId, input);
            break;
          case "live-create":
            result = await handleLiveCreate({ user: { id: userId } }, input);
            break;
          case "live-join":
            result = await handleLiveJoin({ user: { id: userId } }, input);
            break;
          case "live-chat":
            result = await handleLiveSendChat({ user: { id: userId } }, input);
            break;
          case "live-react":
            result = await handleLiveReact({ user: { id: userId } }, input);
            break;
          case "live-heartbeat":
            result = await handleLiveHeartbeat({ user: { id: userId } }, input);
            break;
          case "live-signal":
            result = await handleLiveSignal({ user: { id: userId } }, input);
            break;
          case "live-leave":
            result = await handleLiveLeave({ user: { id: userId } }, input);
            break;
          case "live-remove-chat":
            result = await handleLiveRemoveChat(
              { user: { id: userId } },
              input,
            );
            break;
          case "live-end":
            result = await endHostStreamAtomically(
              await requireDb(),
              userId,
              input.streamId,
              input.circleId,
              input.generation,
            );
            break;
          default:
            res.status(404).json({ error: "unknown owned operation" });
            return;
        }
        res.json({ result: result ?? null });
      } catch (error) {
        const code =
          error && typeof error === "object" && "code" in error
            ? String(error.code)
            : "INTERNAL_SERVER_ERROR";
        const status: Record<string, number> = {
          FORBIDDEN: 403,
          NOT_FOUND: 404,
          CONFLICT: 409,
          BAD_REQUEST: 400,
          SERVICE_UNAVAILABLE: 503,
        };
        res.status(status[code] ?? 500).json({ code });
      }
    });
    server = await new Promise<NonNullable<typeof server>>((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Owned app HTTP listener missing");
    const origin = `http://127.0.0.1:${address.port}`;
    const http = async (operation: string, user: number, body: object) => {
      httpRequests++;
      const response = await fetch(`${origin}/owned-service/${operation}`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: {
          "content-type": "application/json",
          "x-owned-fixture-user": String(user),
          "x-owned-fixture-auth": "synthetic",
        },
        body: JSON.stringify(body),
      });
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      return { status: response.status, body: await response.json() };
    };
    await check(
      "actual0063 app read-only catalog readiness, owner-only helper ACL and protected old-column privilege split",
      async () => {
        const client = await connect();
        try {
          expect(
            (await client.query("SELECT current_user AS role LIMIT 1")).rows[0]
              .role,
          ).toBe("circles_app_runtime");
          expect(
            (await client.query(APPROVED_PRODUCTS_READINESS_SQL)).rows[0].ready,
          ).toBe(true);
          await expect(
            client.query(
              "SELECT circles_ops.approved_products_catalog_exact() LIMIT 1",
            ),
          ).rejects.toMatchObject({ code: "42501" });
          const boundary = (
            await client.query(
              "SELECT has_table_privilege(current_user,'circles_app.circles','INSERT') AS broad_insert,has_table_privilege(current_user,'circles_app.circles','UPDATE') AS broad_update,has_column_privilege(current_user,'circles_app.circles','name','INSERT') AS old_insert,has_column_privilege(current_user,'circles_app.circles','name','UPDATE') AS old_update,has_column_privilege(current_user,'circles_app.circles','paused','INSERT') AS paused_insert,has_column_privilege(current_user,'circles_app.circles','paused','UPDATE') AS paused_update LIMIT 1",
            )
          ).rows[0];
          expect(boundary).toEqual({
            broad_insert: false,
            broad_update: false,
            old_insert: true,
            old_update: true,
            paused_insert: false,
            paused_update: false,
          });
        } finally {
          client.release();
        }
      },
    );
    await check(
      "G14 actual app services over HTTP deny posts/comments for owner/member/moderator/platform-admin, preserve authorized reads",
      async () => {
        for (const actor of [1, 2, 4, 5]) {
          expect(
            (
              await http("post", actor, {
                text: "paused post",
                mediaType: "text",
                circleId: 10,
              })
            ).status,
          ).toBe(403);
          expect(
            (
              await http("comment", actor, {
                postId: 100,
                text: "paused comment",
              })
            ).status,
          ).toBe(403);
          const read = await http("circle", actor, { circleId: 10 });
          expect(read.status).toBe(200);
          expect(read.body.result.paused).toBe(true);
        }
        const before = (
          await q(
            `SELECT (SELECT count(*)::int FROM circles_app.posts WHERE "circleId"=10) AS posts,(SELECT count(*)::int FROM circles_app.comments WHERE "postId"=100) AS comments LIMIT 1`,
          )
        ).rows[0];
        expect(before).toEqual({ posts: 6, comments: 0 });
        expect(
          (
            await http("home-update", 1, {
              circleId: 10,
              welcomeMessage: "Governance preserved while paused",
              rules: ["human review"],
            })
          ).status,
        ).toBe(200);
        const home = await http("home", 2, { circleId: 10 });
        expect(home.status).toBe(200);
        expect(home.body.result.welcomeMessage).toBe(
          "Governance preserved while paused",
        );
        expect(
          (
            await http("post", 2, {
              text: "global remains allowed",
              mediaType: "text",
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await http("comment", 2, {
              postId: 110,
              text: "global comment allowed",
            })
          ).status,
        ).toBe(200);
      },
    );
    await check(
      "G14 paused upload/publication/live-thumbnail claims leave real upload and publication receipt untouched",
      async () => {
        const key =
            "social-encrypted/2/00000000-0000-4000-8000-000000000402.jpg.enc",
          media = `/media/${key}`;
        await q(
          `INSERT INTO circles_app."socialUploads"("userId","storageKey",url,"mimeType",bytes,space) VALUES(2,$1,$2,'image/jpeg',32,'adult')`,
          [key, media],
        );
        expect(
          (
            await http("post", 2, {
              text: "paused upload",
              mediaType: "photo",
              media,
              circleId: 10,
              clientPublishId: "approved-http-paused-upload",
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await http("live-create", 2, {
              title: "paused thumbnail",
              circleId: 10,
              thumbnail: media,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await q(
              `SELECT "claimedAt" FROM circles_app."socialUploads" WHERE "storageKey"=$1 LIMIT 1`,
              [key],
            )
          ).rows[0].claimedAt,
        ).toBe(null);
        expect(
          (
            await q(
              `SELECT count(*)::int AS n FROM circles_publish."postPublishReceipts" WHERE "actorId"=2 AND "operationId"='approved-http-paused-upload' LIMIT 1`,
            )
          ).rows[0].n,
        ).toBe(0);
      },
    );
    await check(
      "G14 real app live admission/chat/reaction/heartbeat/signal denied; leave/end/moderation cleanup allowed",
      async () => {
        // A deliberately pre-existing legacy live row under a paused circle verifies
        // admission rechecks, independent from Admin pause's earlier SQL ending.
        await q(
          `INSERT INTO circles_app.streams(id,"hostId","circleId",title,status,"readyAt") VALUES(304,2,10,'Legacy source live','live',now()); INSERT INTO circles_app."activeHostLeases"("hostId","streamId","lastHeartbeatAt") VALUES(2,304,now()) ON CONFLICT("hostId") DO UPDATE SET "streamId"=304,"lastHeartbeatAt"=now(); INSERT INTO circles_app."liveViewers"("streamId","userId",generation) VALUES(304,1,1); INSERT INTO circles_app."liveChat"("streamId","userId","userName",avatar,text) VALUES(304,2,'Synthetic Author','','existing line')`,
        );
        for (const actor of [1, 2, 4, 5]) {
          expect(
            (
              await http("live-create", actor, {
                title: "new live",
                circleId: 10,
              })
            ).status,
          ).toBe(403);
          expect(
            (await http("live-join", actor, { streamId: 304 })).status,
          ).toBe(403);
          expect(
            (
              await http("live-chat", actor, {
                streamId: 304,
                text: "new chat",
              })
            ).status,
          ).toBe(403);
          expect(
            (await http("live-react", actor, { streamId: 304 })).status,
          ).toBe(403);
        }
        expect(
          (await http("live-heartbeat", 2, { streamId: 304, generation: 1 }))
            .status,
        ).toBe(403);
        expect(
          (
            await http("live-signal", 2, {
              streamId: 304,
              toId: 1,
              generation: 1,
              kind: "offer",
              payload: JSON.stringify({ type: "offer", sdp: "synthetic" }),
            })
          ).status,
        ).toBe(403);
        expect(
          (await http("live-leave", 1, { streamId: 304, generation: 1 }))
            .status,
        ).toBe(200);
        const line = (
          await q(
            `SELECT id FROM circles_app."liveChat" WHERE "streamId"=304 LIMIT 1`,
          )
        ).rows[0].id;
        expect(
          (await http("live-remove-chat", 4, { streamId: 304, chatId: line }))
            .status,
        ).toBe(200);
        expect(
          (
            await http("live-end", 2, {
              streamId: 304,
              circleId: 10,
              generation: 1,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await q(
              "SELECT status::text FROM circles_app.streams WHERE id=304 LIMIT 1",
            )
          ).rows[0].status,
        ).toBe("ended");
        expect(
          (
            await q(
              `SELECT "streamId" FROM circles_app."activeHostLeases" WHERE "hostId"=2 LIMIT 1`,
            )
          ).rows[0].streamId,
        ).toBe(null);
      },
    );
    await check(
      "G07 app HTTP service reports still file with optional threshold reader absent, unique current counts and final decisions unchanged",
      async () => {
        await q(
          "UPDATE circles_admin.settings SET value=jsonb_set(value,'{reportThreshold}','2') WHERE singleton=true",
        );
        const list = () =>
          http("moderation", 4, {
            circleId: 10,
            viewerScope: 4,
            filter: "open",
            limit: 20,
          });
        expect(
          (
            await http("report", 3, {
              postId: 100,
              reason: "changed current report",
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await http("report", 3, {
              postId: 100,
              reason: "same reporter retry",
            })
          ).status,
        ).toBe(200);
        let page = await list();
        expect(page.status).toBe(200);
        expect(
          page.body.result.items.find((c: { id: number }) => c.id === 200),
        ).toMatchObject({
          reviewRequired: false,
          reviewThreshold: 2,
          currentOpenReportCount: 1,
        });
        expect(
          (
            await http("report", 6, {
              postId: 100,
              reason: "second unique reporter",
            })
          ).status,
        ).toBe(200);
        page = await list();
        expect(
          page.body.result.items.find((c: { id: number }) => c.id === 200),
        ).toMatchObject({ reviewRequired: true, currentOpenReportCount: 2 });
        expect(
          (
            await http("report", 3, {
              postId: 101,
              reason: "final case re-report",
            })
          ).status,
        ).toBe(200);
        const detail = await http("detail", 4, {
          circleId: 10,
          viewerScope: 4,
          caseId: 201,
        });
        expect(detail.status).toBe(200);
        expect(detail.body.result.item).toMatchObject({
          status: "kept",
          reviewRequired: false,
        });
        await inspector.query(
          "ALTER FUNCTION circles_admin.read_mobile_report_review_threshold_v1() RENAME TO approved_http_absent_threshold",
        );
        try {
          expect(
            (
              await http("report", 6, {
                postId: 102,
                reason: "reader absent report still files",
              })
            ).status,
          ).toBe(200);
          page = await list();
          expect(page.status).toBe(200);
          expect(
            page.body.result.items.find((c: { id: number }) => c.id === 202),
          ).toMatchObject({ reviewRequired: null, reviewThreshold: null });
        } finally {
          await inspector.query(
            "ALTER FUNCTION circles_admin.approved_http_absent_threshold() RENAME TO read_mobile_report_review_threshold_v1",
          );
        }
        expect(
          (
            await http("moderation", 4, {
              circleId: 10,
              viewerScope: 2,
              filter: "open",
            })
          ).status,
        ).toBe(409);
        expect(
          (
            await http("moderation", 2, {
              circleId: 10,
              viewerScope: 2,
              filter: "open",
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await q(
              `SELECT count(*)::int AS n FROM circles_app."accountSuspensions" LIMIT 1`,
            )
          ).rows[0].n,
        ).toBe(0);
      },
    );
    await check(
      "G13 real public profile badge follows source boolean; consumer profile draft cannot change protected flag",
      async () => {
        const before = (
          await q(
            `SELECT "operatorVerified" FROM circles_app.users WHERE id=2 LIMIT 1`,
          )
        ).rows[0].operatorVerified;
        const read = await http("profile", 2, {});
        expect(read.status).toBe(200);
        expect(read.body.result.operatorVerified).toBe(before);
        const updated = await http("profile-update", 2, {
          name: "Synthetic changed profile",
          handle: "approved-http-2",
          bio: "profile only",
          operatorVerified: !before,
        });
        expect(updated.status).toBe(200);
        expect(updated.body.result.operatorVerified).toBe(before);
        expect(
          (
            await q(
              `SELECT "operatorVerified" FROM circles_app.users WHERE id=2 LIMIT 1`,
            )
          ).rows[0].operatorVerified,
        ).toBe(before);
      },
    );
    await check(
      "G14 source parent lock rechecks after waiting; unpause allows new content but never resurrects ended streams",
      async () => {
        await q("UPDATE circles_app.circles SET paused=false WHERE id=10");
        const holder = await owner.connect();
        let posting: Promise<{ status: number; body: any }> | undefined;
        try {
          await holder.query("BEGIN");
          await holder.query(
            "UPDATE circles_app.circles SET paused=true WHERE id=10",
          );
          posting = http("post", 2, {
            text: "race against pause",
            mediaType: "text",
            circleId: 10,
          });
          const deadline = Date.now() + 3000;
          let waiting = false;
          while (Date.now() < deadline) {
            const fact = await inspector.query(
              "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%circles_app%circles%for update%') AS waiting LIMIT 1",
            );
            if (fact.rows[0].waiting) {
              waiting = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          expect(waiting).toBe(true);
          await holder.query("COMMIT");
          expect((await posting).status).toBe(403);
        } finally {
          await holder.query("ROLLBACK");
          holder.release();
          if (posting) await posting;
        }
        await q("UPDATE circles_app.circles SET paused=false WHERE id=10");
        expect(
          (
            await http("post", 2, {
              text: "new after unpause",
              mediaType: "text",
              circleId: 10,
            })
          ).status,
        ).toBe(200);
        expect((await http("live-join", 2, { streamId: 304 })).status).toBe(
          404,
        );
        expect(
          (
            await q(
              "SELECT status::text FROM circles_app.streams WHERE id IN (300,304) ORDER BY id LIMIT 2",
            )
          ).rows.map((r) => r.status),
        ).toEqual(["ended", "ended"]);
      },
    );
    await check(
      "G14 paused-circle author cleanup succeeds, reported evidence stays held/private with immutable clock, unreported content deletes",
      async () => {
        await q("UPDATE circles_app.circles SET paused=true WHERE id=10");
        await q(
          `INSERT INTO circles_app.posts(id,"authorId","circleId",text,space) VALUES (106,2,10,'Unreported cleanup fixture','adult')`,
        );
        expect((await http("delete", 6, { postId: 106 })).status).toBe(403);
        const cleanup = await http("delete", 2, { postId: 103 });
        expect(cleanup.status).toBe(200);
        expect(cleanup.body.result).toEqual({ success: true });
        const held = (
          await q(
            `SELECT source,reason,"takenDownBy","purgedAt","createdAt","purgeAfter",("purgeAfter"="createdAt"+interval '90 days') AS exact_days FROM circles_app."contentTakedowns" WHERE "targetType"='post' AND "targetId"=103 LIMIT 1`,
          )
        ).rows[0];
        expect(held).toMatchObject({
          source: "author_deleted",
          reason: "author_deleted",
          takenDownBy: 2,
          purgedAt: null,
          exact_days: true,
        });
        expect(
          (
            await q(
              "SELECT count(*)::int AS n FROM circles_app.posts WHERE id=103 LIMIT 1",
            )
          ).rows[0].n,
        ).toBe(1);
        expect(
          (
            await q(
              `SELECT status FROM circles_app."moderationCases" WHERE id=203 LIMIT 1`,
            )
          ).rows[0].status,
        ).toBe("open");
        expect((await http("comments", 2, { postId: 103 })).status).toBe(404);
        // An author-deleted post is hidden from subsequent cleanup requests.
        // This is not an Admin receipt replay. Keep the current resource guard
        // and prove that the denial does not change its retained hold clock.
        expect((await http("delete", 2, { postId: 103 })).status).toBe(404);
        const retried = (
          await q(
            `SELECT "createdAt","purgeAfter" FROM circles_app."contentTakedowns" WHERE "targetType"='post' AND "targetId"=103 LIMIT 1`,
          )
        ).rows[0];
        expect(retried).toEqual({
          createdAt: held.createdAt,
          purgeAfter: held.purgeAfter,
        });
        expect((await http("delete", 2, { postId: 106 })).status).toBe(200);
        expect(
          (
            await q(
              "SELECT count(*)::int AS n FROM circles_app.posts WHERE id=106 LIMIT 1",
            )
          ).rows[0].n,
        ).toBe(0);
        expect(
          (
            await q(
              `SELECT count(*)::int AS n FROM circles_app."contentTakedowns" WHERE "targetType"='post' AND "targetId"=106 LIMIT 1`,
            )
          ).rows[0].n,
        ).toBe(0);
      },
    );
    expect(
      checks.filter((c) => !c.passed).map((c) => c.label),
      "app source-equivalent HTTP check groups must pass",
    ).toEqual([]);
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server!.close((error) => (error ? reject(error) : resolve())),
      );
      server = undefined;
    }
    seam.db = null;
    for (const client of clients) client.release(true);
    await Promise.all([owner.end(), pool.end(), inspector.end()]);
    writeFileSync(
      `${output}/app-http-results.json`,
      JSON.stringify(
        {
          success: checks.length > 0 && checks.every((c) => c.passed),
          checks,
          checkGroups: checks.length,
          passedGroups: checks.filter((c) => c.passed).length,
          assertions: expect.getState().assertionCalls,
          httpRequests,
          listenersClosed: !server,
          poolsEnded: true,
          openBoundaries,
          proof:
            "real isolated HTTP -> current app service functions -> actual private PostgreSQL runtime role; NOT shipped tRPC serialization/auth/router proof. Identity/database acquisition and postcommit external provider/realtime/push seams synthetic; no native/SFU/provider proof.",
        },
        null,
        2,
      ) + "\n",
    );
    vi.unstubAllEnvs();
  }
});
