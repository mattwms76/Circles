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
  hasSocialPostgres17,
  startSocialPostgresFixture,
} from "./social-pg-fixture";

const push = vi.hoisted(() => ({
  calls: [] as { userId: number; body: string }[],
}));
vi.mock("../server/push-notifications", () => ({
  notifyUserPush: async (userId: number, input: { body: string }) => {
    push.calls.push({ userId, body: input.body });
  },
  pushNotificationBody: () => "You have a new message.",
}));
vi.mock("../server/realtime-bus", () => ({
  publishRealtime: () => undefined,
}));

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
let fixture: Awaited<ReturnType<typeof startSocialPostgresFixture>>;

async function seedCircleChat() {
  await fixture.pool.query(`
    insert into circles_app.users (id,"openId",name) values (1,'owner-1','Owner'),(2,'member-2','Member'),(3,'ex-3','Removed');
    insert into circles_app.profiles ("userId",name,handle,bio,avatar) values (1,'Owner','owner1','',''),(2,'Member','member2','',''),(3,'Removed','removed3','','');
    insert into circles_app.circles (id,"ownerId",name,description,category,privacy,image,color,space) values (10,1,'Chat circle','fixture','design','private','','green','adult');
    insert into circles_app.memberships ("circleId","userId",role) values (10,1,'owner'),(10,2,'member');
    insert into circles_app.conversations (id,kind,"circleId") values (20,'circle',10);
    insert into circles_app."conversationParticipants" ("conversationId","userId") values (20,1),(20,2),(20,3);
  `);
}

describe.skipIf(!hasSocialPostgres17)(
  "circle chat push recipients come from current approved memberships",
  () => {
    beforeAll(async () => {
      fixture = await startSocialPostgresFixture();
      seam.db = fixture.db;
    }, 60_000);

    afterAll(async () => {
      await fixture?.stop();
    });

    beforeEach(async () => {
      push.calls.length = 0;
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await seedCircleChat();
      await fixture.seedAdultAges();
    });

    it("does not push message text to a participant whose membership was removed", async () => {
      const { sendMessage } = await import("../server/social-messages");
      await sendMessage(1, 20, {
        text: "meet us at the private address tonight",
      });

      const recipients = push.calls.map((call) => call.userId);
      expect(recipients).toContain(2);
      expect(recipients).not.toContain(3);
      const leaked = push.calls.find((call) => call.userId === 3);
      expect(leaked).toBeUndefined();
    });

    it("still pushes to current approved members", async () => {
      const { sendMessage } = await import("../server/social-messages");
      await sendMessage(1, 20, { text: "hello members" });

      expect(push.calls.map((call) => call.userId)).toEqual([2]);
      expect(push.calls[0].body).toBe("You have a new message.");
    });
  },
);
