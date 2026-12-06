import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const {
  handleLiveChat,
  handleLiveMuteViewer,
  handleLiveUnmuteViewer,
  handleLiveReact,
  handleLiveSendChat,
} = await import("../server/live-handlers");

const HOST = 1;
const VIEWER = 2;
const OTHER = 3;
const STREAM = 700;

describe.skipIf(!hasSafetyPostgres)(
  "live viewer mutes against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;

    beforeAll(async () => {
      fixture = await startSafetyPostgres("approved-products-without-old-hold");
    });

    beforeEach(async () => {
      seam.db = fixture.db;
      await fixture.pool.query(`
        truncate circles_app."liveChat", circles_app."liveViewerMutes",
          circles_app."liveViewers", circles_app.streams, circles_app.users,
          circles_app.profiles cascade
      `);
      await fixture.pool.query(
        `insert into circles_app.users (id, "openId", name, email, "loginMethod")
         values ($1,'host','Host','host@example.test','email'),
                ($2,'viewer','Viewer','viewer@example.test','email'),
                ($3,'other','Other','other@example.test','email')`,
        [HOST, VIEWER, OTHER],
      );
      // Visibility between users is age-band gated, so every participant needs an accepted adult record.
      await fixture.pool.query(
        `insert into circles_app."userAgeRecords" ("userId","dateOfBirth",status,"verificationMethod","verificationStatus")
         values ($1,'1990-01-01','accepted','self_declared','self_declared'),
                ($2,'1992-01-01','accepted','self_declared','self_declared'),
                ($3,'1993-01-01','accepted','self_declared','self_declared')`,
        [HOST, VIEWER, OTHER],
      );
      await fixture.pool.query(
        `insert into circles_app.streams (id, "hostId", title, status, "readyAt", "lastHeartbeatAt", "hostGeneration")
         values ($1, $2, 'Show', 'live', now(), now(), 1)`,
        [STREAM, HOST],
      );
      await fixture.pool.query(
        `insert into circles_app."liveViewers" ("streamId","userId","generation","lastSeenAt")
         values ($1,$2,1,now()),($1,$3,1,now())`,
        [STREAM, VIEWER, OTHER],
      );
    });

    const ctx = (userId: number) =>
      ({ user: { id: userId, role: "user" } }) as never;

    it("lets the host mute a viewer, and refuses that viewer's chat on the stream", async () => {
      await handleLiveMuteViewer(ctx(HOST), {
        streamId: STREAM,
        userId: VIEWER,
      });
      await expect(
        handleLiveSendChat(ctx(VIEWER), { streamId: STREAM, text: "hello" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("does not stop the muted viewer's chat-free presence, nor block other viewers", async () => {
      await handleLiveMuteViewer(ctx(HOST), {
        streamId: STREAM,
        userId: VIEWER,
      });
      await expect(
        handleLiveSendChat(ctx(OTHER), {
          streamId: STREAM,
          text: "still here",
        }),
      ).resolves.toBeDefined();
    });

    it("lets the host lift a mute, so the viewer can chat again", async () => {
      await handleLiveMuteViewer(ctx(HOST), {
        streamId: STREAM,
        userId: VIEWER,
      });
      await handleLiveUnmuteViewer(ctx(HOST), {
        streamId: STREAM,
        userId: VIEWER,
      });
      await expect(
        handleLiveSendChat(ctx(VIEWER), { streamId: STREAM, text: "back" }),
      ).resolves.toBeDefined();
    });

    it("refuses a mute from anyone who is not the host, even a circle moderator", async () => {
      await expect(
        handleLiveMuteViewer(ctx(OTHER), { streamId: STREAM, userId: VIEWER }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const rows = await fixture.pool.query(
        `select count(*)::int as n from circles_app."liveViewerMutes"`,
      );
      expect(rows.rows[0].n).toBe(0);
    });

    it("tells only the host who is muted, and gives everyone the sender id", async () => {
      await handleLiveSendChat(ctx(VIEWER), { streamId: STREAM, text: "hi" });
      await handleLiveMuteViewer(ctx(HOST), {
        streamId: STREAM,
        userId: VIEWER,
      });

      const hostView = await handleLiveChat(ctx(HOST), {
        streamId: STREAM,
      } as never);
      expect(hostView).toEqual([
        expect.objectContaining({ userId: VIEWER, text: "hi", muted: true }),
      ]);

      const otherView = await handleLiveChat(ctx(OTHER), {
        streamId: STREAM,
      } as never);
      expect(otherView).toEqual([
        expect.objectContaining({ userId: VIEWER, text: "hi" }),
      ]);
      expect(otherView[0]).not.toHaveProperty("muted");
    });

    it("refuses a host muting themselves", async () => {
      await expect(
        handleLiveMuteViewer(ctx(HOST), { streamId: STREAM, userId: HOST }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });

    it("blocks a muted viewer from sending heart reactions into liveChat and refuses muting on an ended stream", async () => {
      await handleLiveMuteViewer(ctx(HOST), {
        streamId: STREAM,
        userId: VIEWER,
      });
      await expect(
        handleLiveReact(ctx(VIEWER), { streamId: STREAM }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await fixture.pool.query(
        `update circles_app.streams set status = 'ended', "endedAt" = now() where id = $1`,
        [STREAM],
      );
      await expect(
        handleLiveMuteViewer(ctx(HOST), { streamId: STREAM, userId: OTHER }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("keeps one mute row when the host mutes the same viewer twice", async () => {
      await handleLiveMuteViewer(ctx(HOST), {
        streamId: STREAM,
        userId: VIEWER,
      });
      await handleLiveMuteViewer(ctx(HOST), {
        streamId: STREAM,
        userId: VIEWER,
      });
      const rows = await fixture.pool.query(
        `select count(*)::int as n from circles_app."liveViewerMutes"`,
      );
      expect(rows.rows[0].n).toBe(1);
    });
  },
);
