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

/** Every realtime event published during a call, so the test can see who was told. */
const published = vi.hoisted(() => [] as { userId: number; type: string }[]);
vi.mock("../server/realtime-bus", () => ({
  publishRealtime: (userId: number, event: { type: string }) => {
    published.push({ userId, type: event.type });
  },
}));

const { socialRouter } = await import("../server/social-router");
const { confirmAge } = await import("../server/age-service");

const OWNER = 1;
const CURRENT = 2;
const FORMER = 3;
const CIRCLE = 500;
const CONVERSATION = 900;

function adultDob(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "Typing in a circle conversation against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const caller = (id: number) =>
      socialRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      published.length = 0;
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,3) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,3) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (${CIRCLE},${OWNER},'Club','x','Art','private','adult')`,
      );
      // The former member is still on the conversation's participant list, but no longer a
      // circle member. That is the state the bug depends on.
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role) values (${CIRCLE},${OWNER},'owner'),(${CIRCLE},${CURRENT},'member')`,
      );
      await fixture.pool.query(
        `insert into circles_app.conversations (id,kind,"circleId") values (${CONVERSATION},'circle',${CIRCLE})`,
      );
      await fixture.pool.query(
        `insert into circles_app."conversationParticipants" ("conversationId","userId") values (${CONVERSATION},${OWNER}),(${CONVERSATION},${CURRENT}),(${CONVERSATION},${FORMER})`,
      );
      for (const id of [OWNER, CURRENT, FORMER])
        await confirmAge(id, adultDob(30));
    });

    it("tells current circle members someone is typing, and nobody who has left", async () => {
      await caller(OWNER).typing({ conversationId: CONVERSATION });
      const recipients = published
        .filter((event) => event.type === "typing")
        .map((event) => event.userId);
      expect(recipients).toEqual([CURRENT]);
    });
    it("does not send typing metadata to a retained pending circle participant", async () => {
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role) values (${CIRCLE},${FORMER},'pending')`,
      );
      await caller(CURRENT).typing({
        conversationId: CONVERSATION,
        viewerScope: CURRENT,
      });
      expect(
        published
          .filter((event) => event.type === "typing")
          .map((event) => event.userId),
      ).toEqual([OWNER]);
    });
    it("rejects mismatched actor affinity before publishing any typing hint", async () => {
      await expect(
        caller(OWNER).typing({
          conversationId: CONVERSATION,
          viewerScope: CURRENT,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(published).toEqual([]);
    });
  },
);
