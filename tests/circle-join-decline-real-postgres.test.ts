import { readFileSync } from "node:fs";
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
const REQUESTER = 2;
const MODERATOR = 3;
const MEMBER = 4;

/**
 * Declining a join request must not ban the person, and an owner must be able to see and lift the
 * bans that removals create. These run against a real PostgreSQL schema, not a mock.
 */
describe.skipIf(!hasSafetyPostgres)(
  "Declining join requests and listing bans against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const caller = (id: number) =>
      socialRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });
    const count = async (sql: string) =>
      (await fixture.pool.query(sql)).rows[0].n as number;

    beforeAll(async () => {
      fixture = await startSafetyPostgres("approved-products-without-old-hold");
      // The approved catalog stops at 0063. Join notices need the 0065 kind check.
      await fixture.ownerQuery(
        "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n" +
          readFileSync(
            new URL(
              "../operations/migrations/0065_circles_membership_requests.sql",
              import.meta.url,
            ),
            "utf8",
          ),
      );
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
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,6) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,6) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (400,${OWNER},'Club','x','Art','private','adult')`,
      );
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role) values (400,${OWNER},'owner'),(400,${MODERATOR},'moderator'),(400,${MEMBER},'member')`,
      );
      for (const id of [OWNER, REQUESTER, MODERATOR, MEMBER, 5, 6])
        await confirmAge(id, adultDob(30));
      // REQUESTER asks to join the private circle through the normal path.
      await caller(REQUESTER).joinCircle({ circleId: 400 });
    });

    const membershipRole = async (userId: number) =>
      (
        await fixture.pool.query(
          `select role from circles_app.memberships where "circleId"=400 and "userId"=$1`,
          [userId],
        )
      ).rows[0]?.role ?? null;

    it("declines a pending request without banning, so the person can ask again", async () => {
      expect(await membershipRole(REQUESTER)).toBe("pending");
      await expect(
        caller(MODERATOR).declineJoinRequest({
          circleId: 400,
          userId: REQUESTER,
        }),
      ).resolves.toEqual({ success: true });
      expect(await membershipRole(REQUESTER)).toBeNull();
      expect(
        await count(
          `select count(*)::int n from circles_app."circleBans" where "circleId"=400`,
        ),
      ).toBe(0);
      const audit = await fixture.pool.query(
        `select "actorId","subjectId",action,detail from circles_app."circleMemberAudit" where "circleId"=400`,
      );
      expect(audit.rows).toEqual([
        {
          actorId: MODERATOR,
          subjectId: REQUESTER,
          action: "member_removed",
          detail: "request_declined",
        },
      ]);
      // Not banned: the same person can request again.
      await caller(REQUESTER).joinCircle({ circleId: 400 });
      expect(await membershipRole(REQUESTER)).toBe("pending");
    });

    it("only declines pending requests, and only for an owner or moderator", async () => {
      await expect(
        caller(MEMBER).declineJoinRequest({ circleId: 400, userId: REQUESTER }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      // An approved member cannot be "declined" out of the circle.
      await expect(
        caller(OWNER).declineJoinRequest({ circleId: 400, userId: MEMBER }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(await membershipRole(MEMBER)).toBe("member");
      expect(await membershipRole(REQUESTER)).toBe("pending");
    });

    it("lists bans for owners and moderators, newest first and paginated, and lifts one", async () => {
      await caller(OWNER).removeMember({ circleId: 400, userId: MEMBER });
      await caller(OWNER).removeMember({ circleId: 400, userId: REQUESTER });
      await fixture.pool.query(
        `update circles_app."circleBans" set "createdAt" = now() - interval '1 hour' where "userId"=${MEMBER}`,
      );

      const first = await caller(MODERATOR).bansPage({
        circleId: 400,
        limit: 1,
      });
      expect(first.items.map((ban) => ban.user.id)).toEqual([REQUESTER]);
      expect(first.items[0]!.user.name).toBe("Person 2");
      expect(typeof first.items[0]!.bannedAt).toBe("string");
      expect(first.hasMore).toBe(true);
      const second = await caller(MODERATOR).bansPage({
        circleId: 400,
        limit: 1,
        cursor: first.nextCursor!,
      });
      expect(second.items.map((ban) => ban.user.id)).toEqual([MEMBER]);
      expect(second.hasMore).toBe(false);

      await expect(
        caller(MEMBER).bansPage({ circleId: 400 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller(5).bansPage({ circleId: 400 })).rejects.toMatchObject(
        { code: "FORBIDDEN" },
      );

      await caller(OWNER).unbanMember({ circleId: 400, userId: MEMBER });
      const after = await caller(OWNER).bansPage({ circleId: 400 });
      expect(after.items.map((ban) => ban.user.id)).toEqual([REQUESTER]);
    });
  },
);
