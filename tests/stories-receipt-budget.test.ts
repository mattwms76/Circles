import { randomUUID } from "node:crypto";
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
import {
  consumeRateLimit,
  resetRateLimitsForTests,
} from "../server/rate-limit";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
const { createStory, storyPublicationPayloadHash } =
  await import("../server/stories-service");

describe.skipIf(!hasSafetyPostgres)(
  "Story receipt reconciliation after budget exhaustion against PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      resetRateLimitsForTests();
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId") values (1,'story-author'),(2,'other-author')`,
      );
    });

    it.each(["active", "expired", "deleted"])(
      "reconciles a %s receipt without spending creation budget or bypassing session/payload checks",
      async (state) => {
        const input = {
          viewerScope: 1,
          operationId: randomUUID(),
          text: "Original story",
          mediaType: "text" as const,
        };
        const {
          rows: [receipt],
        } = await fixture.pool.query(
          `
      insert into circles_stories.stories ("authorId","operationId","payloadHash",text,"mediaType","createdAt","expiresAt","deletedAt")
      values (1,$1,$2,$3,'text',
        statement_timestamp() - ($4::boolean::int * interval '2 days'),
        statement_timestamp() + interval '24 hours' - ($4::boolean::int * interval '2 days'),
        case when $5 then statement_timestamp() else null end)
      returning id, to_char("expiresAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "expiresAt"
    `,
          [
            input.operationId,
            storyPublicationPayloadHash(input),
            input.text,
            state === "expired",
            state === "deleted",
          ],
        );
        for (let hit = 0; hit < 30; hit += 1) {
          expect(
            (
              await consumeRateLimit({
                scope: "story-create",
                key: "1",
                limit: 30,
                windowMs: 60 * 60 * 1000,
              })
            ).allowed,
          ).toBe(true);
        }
        const recheck = vi.fn(async () => undefined);
        for (let retry = 0; retry < 35; retry += 1) {
          await expect(createStory(1, input, recheck)).resolves.toEqual({
            viewerId: 1,
            storyId: receipt.id,
            expiresAt: receipt.expiresAt,
          });
        }
        expect(recheck).toHaveBeenCalledTimes(35);
        await expect(
          createStory(1, { ...input, text: "Changed" }),
        ).rejects.toMatchObject({ code: "CONFLICT" });
        await expect(
          createStory(1, input, async () => {
            throw new Error("session revoked");
          }),
        ).rejects.toThrow("session revoked");
        await expect(
          createStory(1, { ...input, operationId: randomUUID() }),
        ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
        const {
          rows: [stored],
        } = await fixture.pool.query(
          `select count(*)::int as n, max(to_char("expiresAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) as expiry from circles_stories.stories`,
        );
        expect(stored).toEqual({ n: 1, expiry: receipt.expiresAt });
      },
    );
  },
);
