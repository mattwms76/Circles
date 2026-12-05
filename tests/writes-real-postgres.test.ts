import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import express from "express";
import { sql } from "drizzle-orm";
import type { Database } from "../server/social-core";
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
import {
  hasWritesPostgres,
  startWritesPostgres,
} from "./helpers/writes-pg-fixture";

// Connection/auth/provider seams are exclusively in this synthetic test harness. SQL and HTTP
// are real; no application session, push provider, full integrated migration chain or native proof.
const seam = vi.hoisted(() => ({
  db: null as unknown,
  failPostProjection: false,
}));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
const published = vi.hoisted(() => [] as { actor: number; event: unknown }[]);
vi.mock("../server/realtime-bus", () => ({
  publishRealtime: (actor: number, event: unknown) => {
    published.push({ actor, event });
  },
}));
vi.mock("../server/push-notifications", () => ({
  notifyUserPush: async () => {
    throw new Error("synthetic provider outage");
  },
  pushNotificationBody: () => "generic",
}));
const { socialRouter } = await import("../server/social-router");
const { confirmAge } = await import("../server/age-service");
const { createPostOperation } = await import("../server/social-posts");
const { sendMessageOperation } =
  await import("../server/social-messages-thread");
const { createCommentOperation } = await import("../server/social-comments");
const { reconcileSocialWrite } =
  await import("../server/social-write-receipts");
const { postOutputWithDb } = await import("../server/social-core");
const ID = "operation-writes-0001";
const CIRCLE = 500;
const CONVERSATION = 900;
const POST = 800;

describe.skipIf(!hasWritesPostgres)(
  "write receipts against synthetic real PostgreSQL and HTTP",
  () => {
    let fixture: Awaited<ReturnType<typeof startWritesPostgres>>;
    let server: Server;
    let baseUrl: string;
    const caller = (actor: number) =>
      createTRPCClient<typeof socialRouter>({
        links: [
          httpBatchLink({
            url: `${baseUrl}/trpc`,
            transformer: superjson,
            headers: { "x-synthetic-actor": String(actor) },
          }),
        ],
      });
    beforeAll(async () => {
      fixture = await startWritesPostgres();
      // Actual admitted enum SQL, each ADD VALUE gets its own autocommit transaction. This focused
      // fixture deliberately retains the safety fixture's reduced live FK baseline; not full-chain proof.
      const migration = readFileSync(
        "operations/migrations/0048_circles_reaction_kinds.sql",
        "utf8",
      );
      const enumStatements = migration.match(/^ALTER TYPE[^;]+;/gm)!;
      const owner = await fixture.pool.connect();
      try {
        await owner.query(
          "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
        );
        await owner.query(
          migration.slice(
            0,
            migration.indexOf("ALTER TYPE circles_app.reaction_type"),
          ),
        );
        for (const statement of enumStatements) await owner.query(statement);
      } finally {
        owner.release();
      }
      const app = express();
      app.use(
        "/trpc",
        createExpressMiddleware({
          router: socialRouter,
          createContext: ({ req, res }) => {
            const actor = Number(req.headers["x-synthetic-actor"]);
            return {
              req,
              res,
              user:
                Number.isSafeInteger(actor) && actor > 0
                  ? ({ id: actor } as never)
                  : null,
            };
          },
        }),
      );
      server = app.listen(0, "127.0.0.1");
      await new Promise<void>((resolve) => server.once("listening", resolve));
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No synthetic HTTP port");
      baseUrl = `http://127.0.0.1:${address.port}`;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      try {
        if (server)
          await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeAllConnections();
          });
      } finally {
        await fixture?.stop();
      }
    }, 30_000);
    beforeEach(async () => {
      published.length = 0;
      seam.db = fixture.db;
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-writes-'||i,'Synthetic '||i from generate_series(1,4) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Synthetic '||i,'synthetic'||i,'','' from generate_series(1,4) i`,
      );
      const dob = `${new Date().getUTCFullYear() - 30}-01-01`;
      for (const id of [1, 2, 3, 4]) await confirmAge(id, dob);
      await fixture.pool.query(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (${CIRCLE},1,'Synthetic Club','x','Art','private','adult')`,
      );
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role) values (${CIRCLE},1,'owner'),(${CIRCLE},2,'member'),(${CIRCLE},3,'pending')`,
      );
      await fixture.pool.query(
        `insert into circles_app.conversations (id,kind,"circleId") values (${CONVERSATION},'circle',${CIRCLE})`,
      );
      await fixture.pool.query(
        `insert into circles_app."conversationParticipants" ("conversationId","userId") values (${CONVERSATION},1),(${CONVERSATION},2),(${CONVERSATION},3),(${CONVERSATION},4)`,
      );
      await fixture.pool.query(
        `insert into circles_app.posts (id,"authorId","circleId",text,"mediaType",space) values (${POST},1,${CIRCLE},'Synthetic parent','text','adult')`,
      );
    });
    it("HTTP concurrent same-ID comments create exactly one comment, activity and receipt", async () => {
      const client = caller(2);
      const input = {
        postId: POST,
        text: " hello 😀\n",
        clientCommentId: ID,
        viewerScope: 2,
      };
      const outcomes = await Promise.all([
        client.commentOperation.mutate(input),
        client.commentOperation.mutate(input),
      ]);
      expect(outcomes[0]?.receipt).toEqual(outcomes[1]?.receipt);
      expect(outcomes[0]?.receipt.status).toBe("committed");
      const counts = await fixture.pool.query(
        `select (select count(*) from circles_app.comments) as comments, (select count(*) from circles_publish."commentWriteReceipts") as receipts, (select count(*) from circles_app."activityItems" where kind='comment_on_your_post') as activities limit 1`,
      );
      expect(counts.rows[0]).toEqual({
        comments: "1",
        receipts: "1",
        activities: "1",
      });
      await expect(
        client.commentOperation.mutate({ ...input, text: "changed" }),
      ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
    });
    it("HTTP receipt-first comment retry survives loss of audience and exposes no unauthorized content", async () => {
      const input = {
        postId: POST,
        text: "hello",
        clientCommentId: ID,
        viewerScope: 2,
      };
      const original = await caller(2).commentOperation.mutate(input);
      await fixture.pool.query(
        `delete from circles_app.memberships where "circleId"=${CIRCLE} and "userId"=2`,
      );
      const retry = await caller(2).commentOperation.mutate(input);
      expect(retry).toEqual({ receipt: original.receipt });
      expect(
        await caller(2).reconcileOperation.mutate({
          ...input,
          kind: "comment",
        }),
      ).toEqual(original.receipt);
      await expect(
        caller(2).commentOperation.mutate({
          ...input,
          clientCommentId: "operation-writes-new-0001",
        }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      expect(
        (
          await caller(4).reconcileOperation.mutate({
            kind: "comment",
            ...input,
            viewerScope: 4,
          })
        ).status,
      ).toBe("absent");
      await expect(
        caller(4).reconcileOperation.mutate({ kind: "comment", ...input }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    });
    it("contains committed message fanout/profile enhancements and retains one durable identity", async () => {
      seam.db = new Proxy(fixture.db, {
        get(target, key) {
          if (key === "select")
            return () => {
              throw new Error("synthetic post-commit select outage");
            };
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const result = await sendMessageOperation(2, CONVERSATION, {
        text: "hello",
        clientMessageId: ID,
      });
      expect(result).toMatchObject({
        receipt: { status: "committed" },
        content: { text: "hello" },
      });
      seam.db = fixture.db;
      await fixture.pool.query(
        `delete from circles_app.memberships where "circleId"=${CIRCLE} and "userId"=2`,
      );
      expect(
        await sendMessageOperation(2, CONVERSATION, {
          text: "hello",
          clientMessageId: ID,
        }),
      ).toEqual({ receipt: result.receipt });
      expect(
        (
          await fixture.pool.query(
            "select count(*) as total from circles_app.messages limit 1",
          )
        ).rows[0]?.total,
      ).toBe("1");
    });
    it("post projection failure and later revocation settle original publication without private DTO", async () => {
      let transactions = 0;
      seam.db = new Proxy(fixture.db, {
        get(target, key) {
          if (key === "transaction")
            return (callback: (tx: unknown) => unknown) =>
              target.transaction(async (tx) => {
                transactions += 1;
                return callback(
                  transactions === 1
                    ? tx
                    : new Proxy(tx, {
                        get(transaction, name) {
                          if (name === "select")
                            return () => {
                              throw new Error(
                                "synthetic profile projection outage",
                              );
                            };
                          const value = Reflect.get(transaction, name);
                          return typeof value === "function"
                            ? value.bind(transaction)
                            : value;
                        },
                      }),
                );
              });
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const input = {
        text: "hello",
        mediaType: "text" as const,
        circleId: CIRCLE,
        clientPublishId: ID,
      };
      const original = await createPostOperation(2, input);
      expect(original).toMatchObject({
        receipt: {
          kind: "post",
          operationId: ID,
          status: "committed",
          entityId: expect.any(Number),
        },
        content: { text: "hello" },
      });
      expect(transactions).toBe(1); // No ancillary/profile projection occurs after the commit.
      seam.db = fixture.db;
      await fixture.pool.query(
        `delete from circles_app.memberships where "circleId"=${CIRCLE} and "userId"=2`,
      );
      expect(await createPostOperation(2, input)).toEqual({
        receipt: original.receipt,
      });
      expect(await reconcileSocialWrite(2, { kind: "post", ...input })).toEqual(
        original.receipt,
      );
    });
    it("deletion leaves durable comment/message tombstones and cannot recreate the old operation", async () => {
      const comment = await createCommentOperation(2, POST, "hello", ID);
      const message = await sendMessageOperation(2, CONVERSATION, {
        text: "hello",
        clientMessageId: ID,
      });
      await fixture.pool.query("delete from circles_app.comments where id=$1", [
        comment.receipt.entityId,
      ]);
      await fixture.pool.query("delete from circles_app.messages where id=$1", [
        message.receipt.entityId,
      ]);
      expect(
        (await createCommentOperation(2, POST, "hello", ID)).receipt,
      ).toEqual({
        kind: "comment",
        operationId: ID,
        status: "removed",
        entityId: null,
      });
      expect(
        (
          await sendMessageOperation(2, CONVERSATION, {
            text: "hello",
            clientMessageId: ID,
          })
        ).receipt.status,
      ).toBe("removed");
      expect(
        (
          await fixture.pool.query(
            "select count(*) as total from circles_app.comments limit 1",
          )
        ).rows[0]?.total,
      ).toBe("0");
    });
    it("typing tells only approved eligible participants and throttles a burst", async () => {
      await caller(1).typing.mutate({ conversationId: CONVERSATION });
      await caller(1).typing.mutate({ conversationId: CONVERSATION });
      expect(
        published
          .filter(
            (entry) => (entry.event as { type: string }).type === "typing",
          )
          .map((entry) => entry.actor),
      ).toEqual([2]);
    });
    it("returns the selected reaction and four bounded counts with no duplicate actor reaction", async () => {
      await caller(2).likePost.mutate({
        postId: POST,
        liked: true,
        kind: "love",
      });
      await caller(2).likePost.mutate({
        postId: POST,
        liked: true,
        kind: "support",
      });
      const post = await postOutputWithDb(
        fixture.db as unknown as Database,
        POST,
        2,
      );
      expect(post).toMatchObject({
        likes: 1,
        liked: true,
        reactionKind: "support",
        reactionCounts: { like: 0, love: 0, celebrate: 0, support: 1 },
      });
    });
    it("HTTP ID pagination ignores nonmonotonic timestamps and acknowledgements never regress or admit foreign/removed targets", async () => {
      await fixture.pool.query(
        `insert into circles_app.messages (id,"conversationId","authorId",text,"createdAt") values (31,${CONVERSATION},1,'first','2026-12-06'),(32,${CONVERSATION},1,'second','2026-12-04'),(33,${CONVERSATION},1,'third','2026-12-05'),(34,${CONVERSATION},1,'last','2026-12-03')`,
      );
      const fresh = await caller(2).messages.query({
        conversationId: CONVERSATION,
        viewerScope: 2,
        limit: 2,
      });
      expect(fresh.map((row) => row.id)).toEqual([33, 34]);
      const older = await caller(2).messages.query({
        conversationId: CONVERSATION,
        viewerScope: 2,
        limit: 2,
        cursor: 33,
      });
      expect(older.map((row) => row.id)).toEqual([31, 32]);
      await caller(2).markRead.mutate({
        conversationId: CONVERSATION,
        throughMessageId: 34,
      });
      await caller(2).markRead.mutate({
        conversationId: CONVERSATION,
        throughMessageId: 31,
      });
      expect(
        (
          await fixture.pool.query(
            'select "lastReadMessageId" from circles_app."conversationParticipants" where "conversationId"=$1 and "userId"=2 limit 1',
            [CONVERSATION],
          )
        ).rows[0]?.lastReadMessageId,
      ).toBe(34);
      await expect(
        caller(2).markRead.mutate({
          conversationId: CONVERSATION,
          throughMessageId: 999,
        }),
      ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
      await caller(1).deleteMessage.mutate({ messageId: 34 });
      await expect(
        caller(2).markRead.mutate({
          conversationId: CONVERSATION,
          throughMessageId: 34,
        }),
      ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    });
    it("legacy message nonces reconcile before authority but cannot move to a changed parent", async () => {
      await fixture.pool.query(
        `insert into circles_app.messages (id,"conversationId","authorId",text,"clientMessageId") values (31,${CONVERSATION},2,'legacy', '${ID}')`,
      );
      const receipt = await caller(2).reconcileOperation.mutate({
        kind: "message",
        text: "legacy",
        conversationId: CONVERSATION,
        clientMessageId: ID,
      });
      expect(receipt).toEqual({
        kind: "message",
        operationId: ID,
        status: "committed",
        entityId: 31,
      });
      await expect(
        caller(2).reconcileOperation.mutate({
          kind: "message",
          text: "legacy",
          conversationId: 999,
          clientMessageId: ID,
        }),
      ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
      await fixture.pool.query(
        `delete from circles_app.memberships where "circleId"=${CIRCLE} and "userId"=2`,
      );
      expect(
        (
          await caller(2).sendMessageOperation.mutate({
            text: "legacy",
            conversationId: CONVERSATION,
            clientMessageId: ID,
          })
        ).receipt,
      ).toEqual(receipt);
      await expect(
        caller(2).sendMessage.mutate({
          text: "legacy",
          conversationId: CONVERSATION,
          clientMessageId: ID,
        }),
      ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
      await expect(
        caller(2).sendMessage.mutate({
          text: "new",
          conversationId: CONVERSATION,
        }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    });
    it("soft moderation removal yields content-free receipts instead of reprojecting retained evidence", async () => {
      const input = { postId: POST, text: "hello", clientCommentId: ID };
      const original = await caller(2).commentOperation.mutate(input);
      await caller(1).deleteComment.mutate({
        commentId: original.receipt.entityId!,
      });
      expect(await caller(2).commentOperation.mutate(input)).toEqual({
        receipt: {
          kind: "comment",
          operationId: ID,
          status: "removed",
          entityId: null,
        },
      });
    });
    it("exact new receipt columns/grants are private and runtime cannot edit immutable payloads", async () => {
      const columns = await fixture.pool.query(
        `select column_name,data_type,is_nullable,ordinal_position from information_schema.columns where table_schema='circles_publish' and table_name='commentWriteReceipts' order by ordinal_position limit 10`,
      );
      expect(columns.rows.map((row) => row.column_name)).toEqual([
        "actorId",
        "operationId",
        "payloadHash",
        "parentId",
        "contentId",
        "createdAt",
      ]);
      expect(columns.rows.map((row) => row.is_nullable)).toEqual([
        "NO",
        "NO",
        "NO",
        "NO",
        "YES",
        "NO",
      ]);
      const grants = await fixture.pool.query(
        `select privilege_type from information_schema.role_table_grants where table_schema='circles_publish' and table_name='commentWriteReceipts' and grantee='circles_app_runtime' order by privilege_type limit 10`,
      );
      expect(grants.rows.map((row) => row.privilege_type)).toEqual([
        "INSERT",
        "SELECT",
      ]);
      await expect(
        fixture.db.execute(
          sql`update circles_publish."commentWriteReceipts" set "payloadHash"='bad'`,
        ),
      ).rejects.toThrow();
    });
  },
);
