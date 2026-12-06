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
import {
  startSocialPostgresFixture,
  hasSocialPostgres17,
} from "./social-pg-fixture";
import {
  createComment,
  getProfile,
  listConversations,
  listConversationsPage,
  markConversationRead,
  openCircleChat,
  sendMessage,
  updateProfile,
} from "../server/social-service";
import { socialRouter } from "../server/social-router";
import type { PoolClient } from "pg";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
let fixture: Awaited<ReturnType<typeof startSocialPostgresFixture>>;
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function settleTransaction(client: PoolClient, work: Promise<unknown>) {
  try {
    const result = await work;
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
async function waitForLock(pid: number) {
  for (let tries = 0; tries < 100; tries++) {
    const rows = await fixture.pool.query(
      "select wait_event_type from pg_stat_activity where pid=$1",
      [pid],
    );
    if (rows.rows[0]?.wait_event_type === "Lock") return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Expected a real PostgreSQL lock wait");
}
async function seedChat() {
  await fixture.pool.query(`
    insert into circles_app.profiles ("userId",name,handle,bio,avatar) values (1,'One','one','',''),(2,'Two','two','','');
    insert into circles_app.circles (id,"ownerId",name,description,category,privacy,image,color,space) values (10,1,'Private chat','fixture','design','private','','green','adult');
    insert into circles_app.memberships ("circleId","userId",role) values (10,1,'owner'),(10,2,'member');
    insert into circles_app.conversations (id,kind,"circleId") values (20,'circle',10);
    insert into circles_app."conversationParticipants" ("conversationId","userId") values (20,1);
    insert into circles_app.messages (id,"conversationId","authorId",text) values (30,20,1,'delivered');
  `);
}

describe.skipIf(!hasSocialPostgres17)(
  "remediation11 social PostgreSQL17.11 whole approved product source boundary",
  () => {
    beforeAll(async () => {
      fixture = await startSocialPostgresFixture();
      seam.db = fixture.db;
      console.info(
        `Social fixture PostgreSQL ${fixture.version}; restricted role source calls; disposable socket-only current product cohort`,
      );
    }, 60_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      fixture.setAfterQuery(async () => undefined);
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,400) i`,
      );
      await fixture.seedAdultAges();
      fixture.trace.length = 0;
    });

    it("recovers historical case-insensitive handle collisions and converges twelve initializers", async () => {
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) values (1,'Old owner','MEMBER-2','','')`,
      );
      const initialized = await getProfile(2);
      expect(initialized.handle).toMatch(/^member-2-[a-f0-9]{24}$/);
      expect((await getProfile(1)).handle).toBe("MEMBER-2");
      const results = await Promise.all(
        Array.from({ length: 12 }, () => getProfile(3)),
      );
      expect(new Set(results.map((profile) => profile.handle)).size).toBe(1);
      const rows = await fixture.pool.query(
        `select count(*)::int as count from circles_app.profiles where "userId"=3`,
      );
      expect(rows.rows[0].count).toBe(1);
      await expect(
        updateProfile(2, {
          name: "Recovered",
          handle: "normal-handle",
          bio: "",
        }),
      ).resolves.toMatchObject({ handle: "normal-handle" });
      await expect(
        updateProfile(1, { name: "Old owner", handle: "MEMBER-2", bio: "" }),
      ).resolves.toMatchObject({ handle: "member-2" });
      await expect(
        updateProfile(3, { name: "Attempt", handle: "@MeMbEr-4", bio: "" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(
        (
          await fixture.pool.query(
            `select count(*)::int as count from circles_app.profiles where "userId"=4`,
          )
        ).rows[0].count,
      ).toBe(0);
    });

    it("both implicit and explicit self-profile reads never insert public state", async () => {
      const caller = socialRouter.createCaller({
        user: { id: 7 } as never,
        req: {} as never,
        res: {} as never,
      });
      await expect(caller.profile()).resolves.toBeNull();
      await expect(caller.profile({})).resolves.toBeNull();
      await expect(caller.profile({ id: 7 })).resolves.toBeNull();
      expect(fixture.trace.some((text) => /^insert/i.test(text))).toBe(false);
      expect(
        (
          await fixture.pool.query(
            "select count(*)::int as count from circles_app.profiles",
          )
        ).rows[0].count,
      ).toBe(0);
      await expect(
        updateProfile(7, {
          name: "Explicit edit",
          handle: "explicit-seven",
          bio: "",
        }),
      ).resolves.toMatchObject({ id: 7 });
    });

    it("pages every reachable thread through stable activity/ID boundaries, filters in SQL, bounds participants, and preserves exact lookup", async () => {
      await fixture.pool.query(`
      insert into circles_app.conversations (id,kind,"directKey","updatedAt") select 1000+i,'direct','1:'||(10+i),'2026-01-01' from generate_series(0,124) i;
      insert into circles_app."conversationParticipants" ("conversationId","userId") select 1000+i,1 from generate_series(0,124) i;
      insert into circles_app."conversationParticipants" ("conversationId","userId") select 1000+i,10+i from generate_series(0,124) i;
      insert into circles_app.messages (id,"conversationId","authorId",text) select 2000+i,1000+i,10+i,'message '||i from generate_series(0,124) i;
      insert into circles_app.circles (id,"ownerId",name,description,category,privacy,image,color,space) values (10,1,'Private room','fixture','design','private','','green','adult'),(11,2,'Forbidden room','fixture','design','private','','green','adult');
      insert into circles_app.memberships ("circleId","userId",role) values (10,1,'owner'),(11,1,'pending');
      insert into circles_app.conversations (id,kind,"circleId") values (1200,'circle',10),(1201,'circle',11);
      insert into circles_app."conversationParticipants" ("conversationId","userId") select 1200,i from generate_series(1,400) i;
    `);
      const first = await listConversationsPage(1, { limit: 10 });
      expect(first.items).toHaveLength(10);
      expect(first.nextCursor).not.toBeNull();
      expect(first.items[0].id).toBe(1124);
      expect(first.nextCursor?.messageCeiling).toBe(2124);
      await fixture.pool.query(
        `insert into circles_app.messages (id,"conversationId","authorId",text) values (9000,1000,10,'new activity outside snapshot')`,
      );
      const seen = first.items.map((item) => item.id);
      let cursor = first.nextCursor;
      let iterations = 0;
      while (cursor) {
        const page = await listConversationsPage(1, { limit: 10, cursor });
        expect(page.items.length).toBeLessThanOrEqual(10);
        seen.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor;
        if (++iterations > 20)
          throw new Error("Inbox continuation did not terminate");
      }
      expect(new Set(seen).size).toBe(126);
      expect(seen.length).toBe(126);
      expect(seen).not.toContain(1201);
      expect((await listConversationsPage(1, { limit: 10 })).items[0].id).toBe(
        1000,
      );
      expect((await listConversations(1, 1000))[0].id).toBe(1000);
      await expect(listConversations(1)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      expect(await listConversations(2, 1000)).toEqual([]);
      expect(
        (
          await listConversationsPage(1, {
            kind: "circle",
            search: "Private room",
          })
        ).items.map((item) => item.id),
      ).toEqual([1200]);
      expect(
        (
          await listConversationsPage(1, {
            kind: "direct",
            search: "Person 10",
          })
        ).items.every((item) => item.name.includes("Person 10")),
      ).toBe(true);
      await expect(
        listConversationsPage(2, { cursor: first.nextCursor! }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        listConversationsPage(1, { cursor: first.nextCursor!, kind: "circle" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      const participantReads = fixture.trace.filter(
        (text) =>
          /^select/i.test(text) &&
          text.includes('from "circles_app"."conversationParticipants"') &&
          !text.includes("exists"),
      );
      expect(participantReads.length).toBeGreaterThan(1);
      expect(participantReads.every((text) => text.includes("limit"))).toBe(
        true,
      );
      expect(fixture.trace.some((text) => /for share/i.test(text))).toBe(true);
      expect(fixture.trace.some((text) => /for update/i.test(text))).toBe(
        false,
      );
    });

    it("excludes pending below-ceiling insertions across a real two-connection commit without omitting existing threads", async () => {
      await fixture.pool.query(`
        insert into circles_app.conversations (id,kind,"directKey") values (10,'direct','1:2'),(20,'direct','1:3'),(30,'direct','1:4');
        insert into circles_app."conversationParticipants" ("conversationId","userId") values (10,1),(10,2),(20,1),(20,3),(30,1),(30,4);
        insert into circles_app.messages (id,"conversationId","authorId",text) values (80,10,2,'older T'),(95,20,3,'boundary'),(100,30,4,'newest');
      `);
      const pending = await fixture.begin();
      try {
        await pending.query("SAVEPOINT below_ceiling");
        await pending.query(`
          insert into circles_app.messages (id,"conversationId","authorId",text) values (98,10,2,'held below ceiling');
          insert into circles_app.conversations (id,kind,"directKey") values (25,'direct','1:5');
          insert into circles_app."conversationParticipants" ("conversationId","userId") values (25,1),(25,5);
          insert into circles_app.messages (id,"conversationId","authorId",text) values (90,25,5,'held conversation');
        `);
        const first = await listConversationsPage(1, { limit: 2 });
        expect(first.items.map((row) => row.id)).toEqual([30, 20]);
        expect(first.nextCursor).toMatchObject({
          activityId: 95,
          messageCeiling: 100,
          conversationCeiling: 30,
        });
        await pending.query("COMMIT");
        // updatedAt must not turn an existing thread into an ineligible new insertion.
        await fixture.pool.query(
          `update circles_app.conversations set "updatedAt"=now(), "inboxCreatedXid"=1 where id=10`,
        );
        const second = await listConversationsPage(1, {
          limit: 2,
          cursor: first.nextCursor!,
        });
        expect(second.items.map((row) => row.id)).toEqual([10]);
        expect(second.nextCursor).toBeNull();
        expect(
          new Set([...first.items, ...second.items].map((row) => row.id)).size,
        ).toBe(3);
        // The fresh live page now sees both commits. The old traversal neither
        // omits T nor adopts a conversation that was pending at its snapshot.
        const fresh = await listConversationsPage(1, { limit: 10 });
        expect(fresh.items.map((row) => row.id)).toEqual([30, 10, 20, 25]);
        expect((await listConversations(1, 10))[0].lastMessage).toBe(
          "held below ceiling",
        );
      } finally {
        await pending.query("ROLLBACK");
        pending.release();
      }
    });

    it("extends the actual health function only at the two column anchors and preserves OID, owner, grants and fallbacks", async () => {
      await fixture.pool.query("create schema if not exists circles_ops");
      await fixture.pool.query(
        readFileSync(
          "operations/migrations/0013_circles_ops_moderation_health.sql",
          "utf8",
        ),
      );
      const metadataSql = `select oid, proowner, proacl::text, prosecdef, proconfig, prosrc from pg_proc where oid='circles_ops.run_daily_migration_health()'::regprocedure`;
      const before = (await fixture.pool.query(metadataSql)).rows[0];
      await fixture.pool.query(
        readFileSync(
          "operations/migrations/0027_circles_ops_inbox_snapshot_health.sql",
          "utf8",
        ),
      );
      const after = (await fixture.pool.query(metadataSql)).rows[0];
      const { prosrc: beforeBody, ...beforeMetadata } = before;
      const { prosrc: afterBody, ...afterMetadata } = after;
      expect(afterMetadata).toEqual(beforeMetadata);
      expect(
        afterBody.split("'inboxCreatedXid'::pg_catalog.name"),
      ).toHaveLength(3);
      expect(
        afterBody.replaceAll(", 'inboxCreatedXid'::pg_catalog.name", ""),
      ).toBe(beforeBody);
      expect(afterBody).toContain("health_history_unavailable");
      expect(afterBody).toContain("days => 90");
      const fields = await fixture.pool.query(
        `select table_name,column_name,data_type,is_nullable from information_schema.columns where table_schema='circles_app' and column_name='inboxCreatedXid' order by table_name`,
      );
      expect(fields.rows).toEqual([
        {
          table_name: "conversations",
          column_name: "inboxCreatedXid",
          data_type: "bigint",
          is_nullable: "NO",
        },
        {
          table_name: "messages",
          column_name: "inboxCreatedXid",
          data_type: "bigint",
          is_nullable: "NO",
        },
      ]);
    });

    it("revocation between candidate selection and protected projection hides the row without losing continuation", async () => {
      await seedChat();
      await fixture.pool.query(`
      insert into circles_app.conversations (id,kind,"directKey") values (21,'direct','2:3');
      insert into circles_app."conversationParticipants" ("conversationId","userId") values (21,2),(21,3);
    `);
      let revoked = false;
      fixture.setAfterQuery(async (text) => {
        if (
          !revoked &&
          text.startsWith("select") &&
          text.includes("coalesce((select max(m.id)") &&
          text.includes("order by")
        ) {
          revoked = true;
          await fixture.pool.query(
            `update circles_app.memberships set role='pending' where "circleId"=10 and "userId"=2`,
          );
        }
      });
      const first = await listConversationsPage(2, { limit: 1 });
      expect(revoked).toBe(true);
      expect(first.items).toEqual([]);
      expect(first.nextCursor?.id).toBe(20);
      const second = await listConversationsPage(2, {
        limit: 1,
        cursor: first.nextCursor!,
      });
      expect(second.items.map((item) => item.id)).toEqual([21]);
      expect(await listConversations(2, 20)).toEqual([]);
    });

    it("reproduces the original conversation-before-circle/FK cycle with real PostgreSQL scheduling", async () => {
      await seedChat();
      const sender = await fixture.begin();
      const opener = await fixture.begin();
      try {
        await sender.query(
          "select id from circles_app.conversations where id=20 for update",
        );
        await opener.query(
          "select id from circles_app.circles where id=10 for update",
        );
        const senderPid = (await sender.query("select pg_backend_pid() as pid"))
          .rows[0].pid;
        const send = settleTransaction(
          sender,
          sender.query(
            "select id from circles_app.circles where id=10 for update",
          ),
        );
        const observed = send.catch((error: unknown) => error);
        await waitForLock(senderPid);
        const open = settleTransaction(
          opener,
          opener.query(
            `insert into circles_app."conversationParticipants" ("conversationId","userId") values (20,2)`,
          ),
        );
        const outcomes = await Promise.allSettled([send, open]);
        await observed;
        expect(
          outcomes.some(
            (outcome) =>
              outcome.status === "rejected" && outcome.reason.code === "40P01",
          ),
        ).toBe(true);
      } finally {
        await sender.query("ROLLBACK");
        await opener.query("ROLLBACK");
        sender.release();
        opener.release();
      }
    });

    it.each(["send", "ack"])(
      "actual %s completes after a circle-first opener while the opener inserts an FK participant",
      async (operation) => {
        await seedChat();
        const acquired = deferred();
        const release = deferred();
        let held = false;
        fixture.setAfterQuery(async (text) => {
          if (
            !held &&
            text.includes('from "circles_app"."circles"') &&
            text.includes("for update")
          ) {
            held = true;
            acquired.resolve();
            await release.promise;
          }
        });
        const opening = openCircleChat(2, 10);
        await Promise.race([
          acquired.promise,
          opening.then(() => {
            throw new Error("Opener completed without observed circle lock");
          }),
        ]);
        const writing =
          operation === "send"
            ? sendMessage(1, 20, {
                text: "safe send",
                clientMessageId: "remediation-message-0001",
              })
            : markConversationRead(1, 20, 30);
        const writingObserved = writing.catch((error: unknown) => error);
        try {
          // The second source operation is genuinely waiting for circle, not holding conversation.
          let waiting = false;
          for (let tries = 0; tries < 100; tries++) {
            const rows = await fixture.pool.query(
              "select count(*)::int as count from pg_stat_activity where application_name='circles-safety-fixture' and wait_event_type='Lock'",
            );
            if (rows.rows[0].count > 0) {
              waiting = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          expect(waiting).toBe(true);
        } finally {
          release.resolve();
        }
        await expect(opening).resolves.toEqual({ id: 20 });
        await expect(writing).resolves.toMatchObject(
          operation === "send" ? { text: "safe send" } : { success: true },
        );
        await writingObserved;
        await fixture.pool.query(
          `update circles_app.memberships set role='pending' where "circleId"=10 and "userId"=2`,
        );
        await expect(
          sendMessage(2, 20, { text: "denied" }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(markConversationRead(2, 20, 30)).rejects.toMatchObject({
          code: "FORBIDDEN",
        });
      },
    );

    it("reproduces reciprocal author-FK/recipient UPDATE deadlock then actual comments succeed with NO KEY UPDATE", async () => {
      await fixture.pool.query(`
      insert into circles_app.profiles ("userId",name,handle,bio,avatar) values (1,'One','one','',''),(2,'Two','two','','');
      insert into circles_app.posts (id,"authorId",text,"mediaType") values (10,1,'One post','text'),(20,2,'Two post','text');
    `);
      const a = await fixture.begin();
      const b = await fixture.begin();
      try {
        await a.query(
          `insert into circles_app.comments ("authorId","postId",text) values (1,20,'old A')`,
        );
        await b.query(
          `insert into circles_app.comments ("authorId","postId",text) values (2,10,'old B')`,
        );
        const pid = (await a.query("select pg_backend_pid() as pid")).rows[0]
          .pid;
        const first = settleTransaction(
          a,
          a.query("select id from circles_app.users where id=2 for update"),
        );
        const observed = first.catch((error: unknown) => error);
        await waitForLock(pid);
        const second = settleTransaction(
          b,
          b.query("select id from circles_app.users where id=1 for update"),
        );
        const outcomes = await Promise.allSettled([first, second]);
        await observed;
        expect(
          outcomes.some(
            (outcome) =>
              outcome.status === "rejected" && outcome.reason.code === "40P01",
          ),
        ).toBe(true);
      } finally {
        await a.query("ROLLBACK");
        await b.query("ROLLBACK");
        a.release();
        b.release();
      }
      const inserted = deferred();
      let arrivals = 0;
      fixture.setAfterQuery(async (text) => {
        if (text.startsWith('insert into "circles_app"."comments"')) {
          if (++arrivals === 2) inserted.resolve();
          await inserted.promise;
        }
      });
      const results = await Promise.all([
        createComment(1, 20, "new A"),
        createComment(2, 10, "new B"),
      ]);
      expect(results).toHaveLength(2);
      expect(arrivals).toBe(2);
      expect(
        fixture.trace.some((text) => text.includes("for no key update")),
      ).toBe(true);
      expect(
        (
          await fixture.pool.query(
            `select count(*)::int as count from circles_app."activityItems"`,
          )
        ).rows[0].count,
      ).toBe(2);
    });
  },
);
