import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";
import {
  graduationBirthday,
  graduationNoticeOpen,
} from "../server/teen-graduation";

// Pure window rules: no database, no clock.
describe("teen graduation window", () => {
  it("puts the birthday 18 years after the date of birth", () => {
    expect(graduationBirthday("2009-12-05").toISOString()).toBe(
      "2027-12-05T00:00:00.000Z",
    );
  });

  it("opens seven days before the birthday and closes at it", () => {
    const dob = "2009-12-05";
    expect(graduationNoticeOpen(dob, new Date("2027-11-27T23:59:59Z"))).toBe(
      false,
    );
    expect(graduationNoticeOpen(dob, new Date("2027-11-28T00:00:00Z"))).toBe(
      true,
    );
    expect(graduationNoticeOpen(dob, new Date("2027-12-04T23:59:59Z"))).toBe(
      true,
    );
    expect(graduationNoticeOpen(dob, new Date("2027-12-05T00:00:00Z"))).toBe(
      false,
    );
  });
});

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
const push = vi.hoisted(() => ({
  notifyUserPush: vi.fn(async (_userId: number, _payload: unknown) => {}),
}));
vi.mock("../server/push-notifications", () => push);

const {
  getTeenGraduationStatus,
  recordGraduationChoice,
  runGraduationMoves,
  sendGraduationReminders,
} = await import("../server/teen-graduation");

const DAY = 24 * 60 * 60 * 1000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const yearsAgo = (years: number, plusDays = 0) => {
  const now = new Date();
  return new Date(
    Date.UTC(
      now.getUTCFullYear() - years,
      now.getUTCMonth(),
      now.getUTCDate(),
    ) +
      plusDays * DAY,
  );
};

// A teen whose 18th birthday is three days away: inside the choice window today.
const TEEN_DOB = iso(yearsAgo(18, 3));
// An adult whose birthday passed yesterday: moves can run now.
const ADULT_DOB = iso(yearsAgo(18, -1));
const TEEN = 1;
const MEMBER = 2;
const ADULT = 3;
const TEEN_CIRCLE = 800;
const ADULT_CIRCLE = 801;

describe.skipIf(!hasSafetyPostgres)(
  "teen graduation against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    beforeAll(async () => {
      fixture = await startSafetyPostgres("approved-products-without-old-hold");
    });

    beforeEach(async () => {
      seam.db = fixture.db;
      await fixture.pool.query(`
        truncate circles_app."teenGraduationChoices", circles_app.memberships,
          circles_app.circles, circles_app."userAgeRecords", circles_app.users cascade
      `);
      await fixture.pool.query(
        `insert into circles_app.users (id, "openId", name, email, "loginMethod")
         values ($1,'teen','Teen','teen@example.test','email'),
                ($2,'member','Member','member@example.test','email'),
                ($3,'adult','Adult','adult@example.test','email')`,
        [TEEN, MEMBER, ADULT],
      );
      await fixture.pool.query(
        `insert into circles_app."userAgeRecords" ("userId","dateOfBirth",status,"verificationMethod","verificationStatus")
         values ($1,$4,'accepted','self_declared','self_declared'),
                ($2,$5,'accepted','self_declared','self_declared'),
                ($3,$6,'accepted','self_declared','self_declared')`,
        [TEEN, MEMBER, ADULT, TEEN_DOB, TEEN_DOB, ADULT_DOB],
      );
      await fixture.pool.query(
        `insert into circles_app.circles (id, name, description, category, privacy, space, "ownerId")
         values ($1,'Teen Crew','For the crew','social','private','teen',$2),
                ($3,'Adult Circle','Grown','social','private','adult',$2)`,
        [TEEN_CIRCLE, TEEN, ADULT_CIRCLE],
      );
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role)
         values ($1,$2,'owner'),($1,$3,'member'),($4,$5,'owner')`,
        [TEEN_CIRCLE, TEEN, MEMBER, ADULT_CIRCLE, ADULT],
      );
    });

    it("shows a teen their Teen Space circles and that choices are open", async () => {
      const status = await getTeenGraduationStatus(TEEN);
      expect(status).toMatchObject({ phase: "upcoming", choicesOpen: true });
      expect(status.phase === "upcoming" && status.circles).toEqual([
        { id: TEEN_CIRCLE, name: "Teen Crew", choice: null },
      ]);
    });

    it("records a teen's move choice for a circle they own", async () => {
      await recordGraduationChoice(TEEN, {
        circleId: TEEN_CIRCLE,
        choice: "move",
      });
      const rows = await fixture.pool.query(
        `select choice from circles_app."teenGraduationChoices" where "userId"=$1`,
        [TEEN],
      );
      expect(rows.rows).toEqual([{ choice: "move" }]);
    });

    it("lets a teen change their mind before the birthday", async () => {
      await recordGraduationChoice(TEEN, {
        circleId: TEEN_CIRCLE,
        choice: "move",
      });
      await recordGraduationChoice(TEEN, {
        circleId: TEEN_CIRCLE,
        choice: "leave",
      });
      const rows = await fixture.pool.query(
        `select choice from circles_app."teenGraduationChoices" where "userId"=$1`,
        [TEEN],
      );
      expect(rows.rows).toEqual([{ choice: "leave" }]);
    });

    it("refuses a choice outside the seven-day window", async () => {
      const tooEarly = new Date(graduationBirthdayMs(TEEN_DOB) - 10 * DAY);
      await expect(
        recordGraduationChoice(
          TEEN,
          { circleId: TEEN_CIRCLE, choice: "move" },
          tooEarly,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("refuses a choice from a member who is not the owner", async () => {
      await expect(
        recordGraduationChoice(MEMBER, {
          circleId: TEEN_CIRCLE,
          choice: "move",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("refuses a choice for a circle that is already in Adult Space", async () => {
      await expect(
        recordGraduationChoice(ADULT, {
          circleId: ADULT_CIRCLE,
          choice: "move",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("moves a chosen circle to Adult Space after the birthday, without its members", async () => {
      await recordGraduationChoice(TEEN, {
        circleId: TEEN_CIRCLE,
        choice: "move",
      });
      // The birthday has passed, so the owner is now an adult: run the move as them.
      await fixture.pool.query(
        `update circles_app."userAgeRecords" set "dateOfBirth"=$2 where "userId"=$1`,
        [TEEN, ADULT_DOB],
      );

      const result = await runGraduationMoves(TEEN);
      expect(result).toEqual({ moved: 1 });

      const moved = await fixture.pool.query(
        `select c.name, c.space, m.role, m."userId"
           from circles_app."teenGraduationChoices" g
           join circles_app.circles c on c.id = g."movedCircleId"
           join circles_app.memberships m on m."circleId" = c.id
          where g."userId"=$1`,
        [TEEN],
      );
      expect(moved.rows).toEqual([
        { name: "Teen Crew", space: "adult", role: "owner", userId: TEEN },
      ]);
    });

    it("does not create the same adult circle twice when the move runs again", async () => {
      await recordGraduationChoice(TEEN, {
        circleId: TEEN_CIRCLE,
        choice: "move",
      });
      await fixture.pool.query(
        `update circles_app."userAgeRecords" set "dateOfBirth"=$2 where "userId"=$1`,
        [TEEN, ADULT_DOB],
      );
      await runGraduationMoves(TEEN);
      expect(await runGraduationMoves(TEEN)).toEqual({ moved: 0 });
      const count = await fixture.pool.query(
        `select count(*)::int as n from circles_app.circles where name='Teen Crew' and space='adult'`,
      );
      expect(count.rows[0].n).toBe(1);
    });

    it("does not resurrect a completed move if the graduated adult circle is later deleted, and skips taken-down teen circles", async () => {
      await recordGraduationChoice(TEEN, {
        circleId: TEEN_CIRCLE,
        choice: "move",
      });
      await fixture.pool.query(
        `update circles_app."userAgeRecords" set "dateOfBirth"=$2 where "userId"=$1`,
        [TEEN, ADULT_DOB],
      );
      await runGraduationMoves(TEEN);
      // Delete the moved adult circle: movedCircleId becomes NULL via ON DELETE SET NULL,
      // while movedAt stays set.
      await fixture.pool.query(
        `delete from circles_app.circles where space='adult' and name='Teen Crew'`,
      );
      expect(await getTeenGraduationStatus(TEEN)).toEqual({ phase: "none" });
      expect(await runGraduationMoves(TEEN)).toEqual({ moved: 0 });
    });

    it("creates nothing for a circle the teen chose to leave behind", async () => {
      await recordGraduationChoice(TEEN, {
        circleId: TEEN_CIRCLE,
        choice: "leave",
      });
      await fixture.pool.query(
        `update circles_app."userAgeRecords" set "dateOfBirth"=$2 where "userId"=$1`,
        [TEEN, ADULT_DOB],
      );
      expect(await runGraduationMoves(TEEN)).toEqual({ moved: 0 });
    });

    it("sends a teen one graduation reminder when the birthday is inside the window", async () => {
      push.notifyUserPush.mockClear();
      expect(await sendGraduationReminders()).toEqual({ sent: 1 });
      expect(push.notifyUserPush).toHaveBeenCalledTimes(1);
      expect(push.notifyUserPush.mock.calls[0][0]).toBe(TEEN);
      // A second run, even overlapping, claims nothing new.
      expect(await sendGraduationReminders()).toEqual({ sent: 0 });
      expect(push.notifyUserPush).toHaveBeenCalledTimes(1);
    });

    it("does not remind a teen who owns no Teen Space circle", async () => {
      push.notifyUserPush.mockClear();
      // MEMBER is a teen with the same birthday window, but only as a member, not an owner.
      await sendGraduationReminders();
      const reminded = push.notifyUserPush.mock.calls.map((call) => call[0]);
      expect(reminded).not.toContain(MEMBER);
    });

    it("does not remind an adult whose birthday has already passed", async () => {
      push.notifyUserPush.mockClear();
      await sendGraduationReminders();
      const reminded = push.notifyUserPush.mock.calls.map((call) => call[0]);
      expect(reminded).not.toContain(ADULT);
    });

    it("refuses to run moves while the account is still a teen", async () => {
      await recordGraduationChoice(TEEN, {
        circleId: TEEN_CIRCLE,
        choice: "move",
      });
      await expect(runGraduationMoves(TEEN)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
  },
);

function graduationBirthdayMs(dateOfBirth: string): number {
  return graduationBirthday(dateOfBirth).getTime();
}
