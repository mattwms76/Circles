import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * An overturned appeal restored the post but left the case claiming it was removed, so the queue
 * showed a state the content was no longer in.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("overturned appeals reconcile the case", () => {
  it("sets the case to kept when the removal is reversed", () => {
    const service = read("server/moderation-service.ts");
    const decide = service.slice(
      service.indexOf("export async function decideModerationAppeal"),
    );
    const overturn = decide.slice(
      decide.indexOf('expectedStatus === "overturned"'),
    );
    expect(overturn).toContain("restoreCircleModerationRemoval");
    // The case row must move out of "removed" too.
    expect(overturn).toContain('status: "kept"');
    expect(overturn).toContain("resolvedAt");
  });

  it("leaves an upheld removal alone", () => {
    const service = read("server/moderation-service.ts");
    const decide = service.slice(
      service.indexOf("export async function decideModerationAppeal"),
    );
    const overturn = decide.slice(
      decide.indexOf('expectedStatus === "overturned"'),
    );
    // The status write lives inside the overturned branch only.
    const beforeOverturn = decide.slice(
      0,
      decide.indexOf('expectedStatus === "overturned"'),
    );
    expect(beforeOverturn).not.toContain('status: "kept"');
    expect(overturn).toContain('status: "kept"');
  });
});

/** Explicit opt-in: parent owns service execution. Default source tests start no services. */
if (process.env.CIRCLES_D6_HTTP_PG === "1") {
  const { vi, beforeAll, beforeEach, afterAll } = await import("vitest");
  const { default: express } = await import("express");
  const { createExpressMiddleware } =
    await import("@trpc/server/adapters/express");
  const { createTRPCClient, httpBatchLink } = await import("@trpc/client");
  const { default: superjson } = await import("superjson");
  const { startSafetyPostgres, SAFETY_PG_BIN } =
    await import("./helpers/safety-pg-fixture");
  if (!SAFETY_PG_BIN)
    throw new Error(
      "D6 PostgreSQL binary required; no skip or remote fallback.",
    );
  let db: unknown = null; // Fixture seam; real query/transaction implementation is supplied by Drizzle.
  vi.doMock("../server/db", () => ({ getDb: async () => db }));
  vi.doMock("../server/push-notifications", () => ({
    notifyUserPush: vi.fn(async () => undefined),
  }));
  const { moderationRouter } = await import("../server/moderation-router");
  const { activityRouter } = await import("../server/activity-router");
  const { router } = await import("../server/_core/trpc");
  const application = router({
    moderation: moderationRouter,
    activity: activityRouter,
  });
  describe("D6 real loopback HTTP/tRPC/private PostgreSQL (synthetic auth context only)", () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    let server: import("node:http").Server | undefined;
    let origin = "";
    const client = (actor: number) =>
      createTRPCClient<typeof application>({
        links: [
          httpBatchLink({
            url: `${origin}/trpc`,
            transformer: superjson,
            headers: { "x-d6-fixture-actor": String(actor) },
            fetch: (url, init) =>
              fetch(url, {
                ...init,
                redirect: "error",
                signal: AbortSignal.timeout(10_000),
              }),
          }),
        ],
      });
    const q = (sql: string) => fixture.pool.query(sql);
    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      db = fixture.db;
      const app = express();
      app.use(
        "/trpc",
        createExpressMiddleware({
          router: application,
          createContext: ({ req, res }) => {
            // Test-only actor selection; real sessions, OAuth, providers are not claimed.
            const id = Number(req.headers["x-d6-fixture-actor"]);
            const now = new Date();
            return {
              req,
              res,
              user: [1, 2, 3].includes(id)
                ? {
                    id,
                    openId: `d6-synthetic-${id}`,
                    name: `Synthetic ${id}`,
                    email: null,
                    loginMethod: null,
                    role: "user" as const,
                    createdAt: now,
                    updatedAt: now,
                    lastSignedIn: now,
                  }
                : null,
            };
          },
        }),
      );
      await new Promise<void>((resolve) => {
        server = app.listen(0, "127.0.0.1", resolve);
      });
      const address = server!.address();
      if (
        !address ||
        typeof address === "string" ||
        [3000, 8081].includes(address.port)
      )
        throw new Error("D6 fixture ownership mismatch");
      origin = `http://127.0.0.1:${address.port}`;
    }, 120_000);
    afterAll(async () => {
      try {
        if (server)
          await new Promise<void>((resolve, reject) =>
            server!.close((e) => (e ? reject(e) : resolve())),
          );
      } finally {
        db = null;
        await fixture?.stop();
      }
    }, 30_000);
    beforeEach(async () => {
      await q("TRUNCATE circles_app.users RESTART IDENTITY CASCADE");
      await q(
        `INSERT INTO circles_app.users (id,"openId",name,role) VALUES (1,'d6-owner','Owner','user'),(2,'d6-author','Author','user'),(3,'d6-outsider','Other','user')`,
      );
      await q(
        `INSERT INTO circles_app.profiles ("userId",name,handle,bio,avatar) SELECT id,name,'d6-'||id,'','' FROM circles_app.users`,
      );
      await q(
        `INSERT INTO circles_app."userAgeRecords" ("userId","dateOfBirth",status,"verificationMethod","verificationStatus") SELECT id,'1990-01-01','accepted','synthetic','verified' FROM circles_app.users`,
      );
      await q(
        `INSERT INTO circles_app.circles (id,"ownerId",name,description,category,privacy,space) VALUES (1,1,'D6 private','Synthetic','Art','private','adult'),(2,3,'D6 foreign','Synthetic','Art','private','adult')`,
      );
      await q(
        `INSERT INTO circles_app.memberships ("circleId","userId",role) VALUES (1,1,'owner'),(1,2,'member'),(2,3,'owner')`,
      );
      await q(
        `INSERT INTO circles_app.posts (id,"authorId","circleId",text,space) VALUES (101,2,1,'D6 protected moment','adult')`,
      );
      await q(
        `INSERT INTO circles_app."moderationCases" (id,"circleId","postId","sourcePostId","subjectUserId",status,"reportCount") VALUES (1,1,101,101,2,'removed',2)`,
      );
      await q(
        `INSERT INTO circles_app."moderationAppeals" ("caseId","authorId",reason,status) VALUES (1,2,'Reconsider','pending')`,
      );
      await q(
        `INSERT INTO circles_app."contentTakedowns" ("targetType","targetId",reason,source,"takenDownBy") VALUES ('post',101,'circle_moderation','circle_moderation',1)`,
      );
      await q(
        `INSERT INTO circles_app."activityItems" (id,"recipientId",kind,"sourceId","circleId") VALUES (1,2,'moderation_appeal_decided',1,1)`,
      );
    });
    const overturn = () =>
      client(1).moderation.decideAppeal.mutate({
        circleId: 1,
        viewerScope: 1,
        caseId: 1,
        decision: "overturn",
        note: "",
      });
    const outcomes = async () => ({
      author: await client(2).activity.resolveTarget.query({
        viewerScope: 2,
        id: 1,
      }),
      moderator: await client(1).moderation.detail.query({
        circleId: 1,
        viewerScope: 1,
        caseId: 1,
      }),
    });
    it("confirms restored content through ordinary reads and retains the case", async () => {
      await overturn();
      const result = await outcomes();
      expect(result.author.target).toMatchObject({
        type: "moderation",
        contentOutcome: "restored",
      });
      expect(result.author.target).not.toHaveProperty("post");
      expect(result.moderator).toMatchObject({
        contentOutcome: "restored",
        item: { id: 1, status: "kept" },
        post: { id: 101 },
      });
      expect(
        (
          await q(
            'SELECT status FROM circles_app."moderationCases" WHERE id=1 LIMIT 1',
          )
        ).rows,
      ).toEqual([{ status: "kept" }]);
    });
    it("independent admin takedown stays unavailable without private reason/body disclosure", async () => {
      await q(
        `UPDATE circles_app."contentTakedowns" SET source='admin',reason='private-admin-evidence' WHERE "targetType"='post' AND "targetId"=101`,
      );
      await overturn();
      const result = await outcomes();
      expect(result.author.target).toMatchObject({
        contentOutcome: "unavailable",
      });
      expect(result.moderator.contentOutcome).toBe("unavailable");
      expect(result.moderator.post).toBeNull();
      expect(JSON.stringify(result)).not.toContain("private-admin-evidence");
      expect(JSON.stringify(result)).not.toContain("D6 protected moment");
    });
    it("missing/purged retained content never receives a restoration promise", async () => {
      await q("DELETE FROM circles_app.posts WHERE id=101");
      await q(
        'UPDATE circles_app."moderationAppeals" SET status=\'overturned\' WHERE "caseId"=1',
      );
      await q(
        "UPDATE circles_app.\"moderationCases\" SET status='kept' WHERE id=1",
      );
      const result = await outcomes();
      expect(result.author.target).toMatchObject({
        contentOutcome: "unavailable",
      });
      expect(result.moderator.contentOutcome).toBe("unavailable");
      expect(result.moderator.post).toBeNull();
    });
    it("revoked membership, foreign circle, stale actor affinity and recipient fences remain", async () => {
      await overturn();
      await q(
        'DELETE FROM circles_app.memberships WHERE "circleId"=1 AND "userId"=2',
      );
      expect((await outcomes()).author.target).toMatchObject({
        contentOutcome: "unavailable",
      });
      await expect(
        client(3).moderation.detail.query({
          circleId: 1,
          viewerScope: 3,
          caseId: 1,
        }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      await expect(
        client(1).moderation.detail.query({
          circleId: 2,
          viewerScope: 1,
          caseId: 1,
        }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      await expect(
        client(1).moderation.detail.query({
          circleId: 1,
          viewerScope: 2,
          caseId: 1,
        }),
      ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
      await expect(
        client(3).activity.resolveTarget.query({ viewerScope: 3, id: 1 }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    });
  });
}
