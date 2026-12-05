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
const push = vi.hoisted(() => ({
  notifyUserPush: vi.fn(async (_userId: number, _payload: unknown) => {}),
}));
vi.mock("../server/push-notifications", () => push);

const {
  cancelScheduledStream,
  listUpcomingScheduledStreams,
  markScheduledStreamStarted,
  scheduleStream,
  sendDueScheduleReminders,
} = await import("../server/scheduled-streams");

const HOST = 1;
const OTHER = 2;
const MEMBER_HOST = 3;
const CIRCLE = 900;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOW = new Date("2027-06-01T12:00:00Z");

describe.skipIf(!hasSafetyPostgres)(
  "scheduled streams and reminders against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
    });
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    });

    beforeEach(async () => {
      seam.db = fixture.db;
      push.notifyUserPush.mockClear();
      await fixture.pool.query(`
        truncate circles_app."scheduledStreams", circles_app.memberships,
          circles_app.circles, circles_app.users cascade
      `);
      await fixture.pool.query(
        `insert into circles_app.users (id, "openId", name, email, "loginMethod")
         values ($1,'host','Host','host@example.test','email'),
                ($2,'other','Other','other@example.test','email'),
                ($3,'member','Member','member@example.test','email')`,
        [HOST, OTHER, MEMBER_HOST],
      );
      // Visibility is age-band gated, so every user needs an accepted adult record and the circle a space.
      await fixture.pool.query(
        `insert into circles_app."userAgeRecords" ("userId","dateOfBirth",status,"verificationMethod","verificationStatus")
         values ($1,'1990-01-01','accepted','self_declared','self_declared'),
                ($2,'1991-01-01','accepted','self_declared','self_declared'),
                ($3,'1992-01-01','accepted','self_declared','self_declared')`,
        [HOST, OTHER, MEMBER_HOST],
      );
      await fixture.pool.query(
        `insert into circles_app.circles (id, name, description, category, privacy, space, "ownerId")
         values ($1,'Crew','d','Art','private','adult',$2)`,
        [CIRCLE, OTHER],
      );
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role)
         values ($1,$2,'owner'),($1,$3,'member')`,
        [CIRCLE, OTHER, MEMBER_HOST],
      );
    });

    const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

    it("schedules a stream and lists it for the host", async () => {
      await scheduleStream(
        HOST,
        { title: "Late show", startsAt: at(2 * HOUR) },
        NOW,
      );
      const upcoming = await listUpcomingScheduledStreams(HOST, NOW);
      expect(upcoming).toHaveLength(1);
      expect(upcoming[0]).toMatchObject({ hostId: HOST, title: "Late show" });
    });

    it("refuses a blank title, a start too soon, and a start too far away", async () => {
      await expect(
        scheduleStream(HOST, { title: "   ", startsAt: at(2 * HOUR) }, NOW),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        scheduleStream(HOST, { title: "Soon", startsAt: at(MIN) }, NOW),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        scheduleStream(
          HOST,
          { title: "Far", startsAt: at(31 * 24 * HOUR) },
          NOW,
        ),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });

    it("hides an inaccessible private circle just like a missing circle", async () => {
      await expect(
        scheduleStream(
          HOST,
          { title: "Crew", startsAt: at(2 * HOUR), circleId: CIRCLE },
          NOW,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        scheduleStream(
          HOST,
          {
            title: "Missing",
            startsAt: at(2 * HOUR),
            circleId: CIRCLE + 1,
          },
          NOW,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await listUpcomingScheduledStreams(HOST, NOW)).toEqual([]);
    });

    it("allows a circle member to schedule into that circle", async () => {
      const row = await scheduleStream(
        MEMBER_HOST,
        { title: "Crew", startsAt: at(2 * HOUR), circleId: CIRCLE },
        NOW,
      );
      expect(row).toMatchObject({ circleId: CIRCLE, hostId: MEMBER_HOST });
    });

    it("sends the host one reminder inside the lead window, and never a second", async () => {
      await scheduleStream(
        HOST,
        { title: "Show", startsAt: at(10 * MIN) },
        NOW,
      );
      // Ten minutes ahead is inside the fifteen-minute lead.
      expect(await sendDueScheduleReminders(NOW)).toEqual({ sent: 1 });
      expect(push.notifyUserPush).toHaveBeenCalledTimes(1);
      expect(push.notifyUserPush.mock.calls[0][0]).toBe(HOST);
      // A second run, even overlapping, claims nothing new.
      expect(await sendDueScheduleReminders(NOW)).toEqual({ sent: 0 });
      expect(push.notifyUserPush).toHaveBeenCalledTimes(1);
    });

    it("does not remind before the lead window opens", async () => {
      await scheduleStream(
        HOST,
        { title: "Later", startsAt: at(2 * HOUR) },
        NOW,
      );
      expect(await sendDueScheduleReminders(NOW)).toEqual({ sent: 0 });
      expect(push.notifyUserPush).not.toHaveBeenCalled();
    });

    it("never reminds a cancelled schedule", async () => {
      const row = await scheduleStream(
        HOST,
        { title: "Off", startsAt: at(10 * MIN) },
        NOW,
      );
      await cancelScheduledStream(HOST, row.id);
      expect(await sendDueScheduleReminders(NOW)).toEqual({ sent: 0 });
      expect(push.notifyUserPush).not.toHaveBeenCalled();
    });

    it("lets only the host cancel their own schedule", async () => {
      const row = await scheduleStream(
        HOST,
        { title: "Mine", startsAt: at(2 * HOUR) },
        NOW,
      );
      await expect(cancelScheduledStream(OTHER, row.id)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(cancelScheduledStream(HOST, row.id)).resolves.toEqual({
        success: true,
      });
    });

    it("hides a schedule and skips its reminder once the host starts the stream", async () => {
      await scheduleStream(
        HOST,
        { title: "Going live early", startsAt: at(10 * MIN) },
        NOW,
      );
      const stream = await fixture.pool.query(
        `insert into circles_app.streams ("hostId",title,status) values ($1,'Going live early','live') returning id`,
        [HOST],
      );
      await fixture.db.transaction(async (tx) => {
        await markScheduledStreamStarted(
          tx as never,
          HOST,
          null,
          stream.rows[0].id as number,
          NOW,
        );
      });
      expect(await listUpcomingScheduledStreams(HOST, NOW)).toEqual([]);
      expect(await sendDueScheduleReminders(NOW)).toEqual({ sent: 0 });
    });

    it("never sends a reminder for a start time that is long past", async () => {
      await scheduleStream(
        HOST,
        { title: "Missed", startsAt: at(10 * MIN) },
        NOW,
      );
      const twoDaysLater = new Date(NOW.getTime() + 2 * 24 * HOUR);
      expect(await sendDueScheduleReminders(twoDaysLater)).toEqual({ sent: 0 });
      expect(push.notifyUserPush).not.toHaveBeenCalled();
    });
  },
);
