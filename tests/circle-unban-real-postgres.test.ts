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

const { socialRouter } = await import("../server/social-router");
const { confirmAge } = await import("../server/age-service");

/** An adult birth date, as the age gate expects, `years` before today. */
function adultDob(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

const OWNER = 1;
const BANNED = 2;
const BYSTANDER = 3;

/**
 * Lifting a ban must work for the person who was removed. A removed member has no membership
 * left and is usually not visible to the moderator, so the unban path must not depend on that
 * visibility. These run against a real PostgreSQL schema, not a mock.
 */
describe.skipIf(!hasSafetyPostgres)(
  "Lifting a circle ban against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const caller = (id: number) =>
      socialRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });

    beforeAll(async () => {
      fixture = await startSafetyPostgres("approved-products-without-old-hold");
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,4) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,4) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (400,${OWNER},'Club','x','Art','private','adult')`,
      );
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role) values (400,${OWNER},'owner'),(400,${BANNED},'member'),(400,${BYSTANDER},'member')`,
      );
      for (const id of [OWNER, BANNED, BYSTANDER])
        await confirmAge(id, adultDob(30));
    });

    it("lets a moderator lift a ban on a member who was removed", async () => {
      await caller(OWNER).removeMember({ circleId: 400, userId: BANNED });
      const banned = await fixture.pool.query(
        `select count(*)::int n from circles_app."circleBans" where "circleId"=400 and "userId"=${BANNED}`,
      );
      expect(banned.rows[0].n).toBe(1);

      await expect(
        caller(OWNER).unbanMember({ circleId: 400, userId: BANNED }),
      ).resolves.toEqual({ success: true });

      const after = await fixture.pool.query(
        `select count(*)::int n from circles_app."circleBans" where "circleId"=400 and "userId"=${BANNED}`,
      );
      expect(after.rows[0].n).toBe(0);
      // Lifting a ban does not put the person back in the circle.
      const membership = await fixture.pool.query(
        `select count(*)::int n from circles_app.memberships where "circleId"=400 and "userId"=${BANNED}`,
      );
      expect(membership.rows[0].n).toBe(0);
    });

    it("refuses to lift a ban from someone who is not a moderator", async () => {
      await caller(OWNER).removeMember({ circleId: 400, userId: BANNED });
      await expect(
        caller(BYSTANDER).unbanMember({ circleId: 400, userId: BANNED }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("says so, rather than succeeding silently, when there is no ban to lift", async () => {
      await expect(
        caller(OWNER).unbanMember({ circleId: 400, userId: BYSTANDER }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  },
);
