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
const { liveRouter } = await import("../server/live-router");

const HOST = 1;
const MODERATOR = 2;
const VIEWER = 3;
const CIRCLE = 700;
const STREAM = 800;

function adultDob(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "live.removeChat against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const live = (id: number) =>
      liveRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);

    async function chatLine(userId: number, text: string): Promise<number> {
      const { rows } = await q(
        `insert into circles_app."liveChat" ("streamId","userId","userName",text)
         values ($1,$2,'Person',$3) returning id`,
        [STREAM, userId, text],
      );
      return rows[0].id as number;
    }
    async function chatExists(id: number): Promise<boolean> {
      const { rows } = await q(
        `select 1 from circles_app."liveChat" where id = $1`,
        [id],
      );
      return rows.length === 1;
    }

    beforeAll(async () => {
      fixture = await startSafetyPostgres("approved-products-without-old-hold");
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      await q(
        'truncate circles_app.users, circles_app.streams, circles_app."liveChat" restart identity cascade',
      );
      await q(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,3) i`,
      );
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,3) i`,
      );
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (${CIRCLE},${HOST},'Club','x','Art','public','adult')`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values (${CIRCLE},${HOST},'owner'),(${CIRCLE},${MODERATOR},'moderator'),(${CIRCLE},${VIEWER},'member')`,
      );
      await q(
        `insert into circles_app.streams (id,"hostId","circleId",title,status,"lastHeartbeatAt","readyAt")
         values (${STREAM},${HOST},${CIRCLE},'live','live',now(),now())`,
      );
      for (const id of [HOST, MODERATOR, VIEWER])
        await confirmAge(id, adultDob(30));
    });

    it("lets a circle moderator remove a chat line and refuses a plain viewer", async () => {
      const line = await chatLine(VIEWER, "abusive line");
      await expect(
        live(VIEWER).removeChat({ streamId: STREAM, chatId: line }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(await chatExists(line)).toBe(true);

      await live(MODERATOR).removeChat({ streamId: STREAM, chatId: line });
      expect(await chatExists(line)).toBe(false);
    });

    it("takes the circle lock before the stream lock, so it cannot deadlock with other live writes", async () => {
      const line = await chatLine(VIEWER, "abusive line");
      // Mimic every other live write (join, heartbeat, chat): circle FOR UPDATE, then stream.
      const other = await fixture.pool.connect();
      try {
        await other.query("begin");
        await other.query(
          `select id from circles_app.circles where id = $1 for update`,
          [CIRCLE],
        );
        const removal = live(MODERATOR).removeChat({
          streamId: STREAM,
          chatId: line,
        });
        // Give the removal time to queue behind the circle lock. With the old stream-first
        // order it would now hold the stream lock, and the next statement would deadlock.
        await new Promise((resolve) => setTimeout(resolve, 300));
        await other.query(
          `select id from circles_app.streams where id = $1 for update`,
          [STREAM],
        );
        await other.query("commit");
        await expect(removal).resolves.toEqual({ success: true });
      } finally {
        other.release();
      }
      expect(await chatExists(line)).toBe(false);
    });
  },
);
