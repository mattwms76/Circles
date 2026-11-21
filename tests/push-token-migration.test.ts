import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const MIGRATION = readFileSync(
  "operations/migrations/0041_circles_push_token_unification.sql",
  "utf8",
);
const APPROVAL =
  "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n";

describe.skipIf(!hasSafetyPostgres)(
  "0041 push token unification (disposable PostgreSQL)",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      for (const id of [1, 2]) {
        await fixture.pool.query(
          `INSERT INTO circles_app.users ("openId","name") VALUES ($1,$2)`,
          [`push-user-${id}`, `Push ${id}`],
        );
      }
    }, 120_000);
    afterAll(async () => {
      await fixture?.stop();
    });

    it("copies legacy tokens once, never overwrites, and leaves the old table intact", async () => {
      const { rows: users } = await fixture.pool.query(
        `SELECT id FROM circles_app.users ORDER BY id LIMIT 2`,
      );
      const [a, b] = users.map((row) => row.id as number);
      await fixture.pool.query(
        `INSERT INTO circles_publish."devicePushTokens" ("userId", token, platform)
         VALUES ($1,'ExponentPushToken[legacy-aaaa]','ios'),
                ($1,'ExponentPushToken[shared-bbbb]','android'),
                ($2,'ExponentPushToken[legacy-cccc]','ios')`,
        [a, b],
      );
      // A token already registered in the unified table under another account must win.
      await fixture.pool.query(
        `INSERT INTO circles_app."devicePushTokens" ("userId","expoPushToken","platform")
         VALUES ($1,'ExponentPushToken[shared-bbbb]','ios')`,
        [b],
      );

      await fixture.pool.query(APPROVAL + MIGRATION);
      await fixture.pool.query(APPROVAL + MIGRATION); // idempotent

      const { rows } = await fixture.pool.query(
        `SELECT "userId","expoPushToken","platform" FROM circles_app."devicePushTokens"
         ORDER BY "expoPushToken"`,
      );
      expect(rows.map((r) => r.expoPushToken)).toEqual([
        "ExponentPushToken[legacy-aaaa]",
        "ExponentPushToken[legacy-cccc]",
        "ExponentPushToken[shared-bbbb]",
      ]);
      const shared = rows.find((r) => r.expoPushToken.includes("shared"));
      expect(shared).toMatchObject({ userId: b, platform: "ios" });
      const legacy = await fixture.pool.query(
        `SELECT count(*)::int AS n FROM circles_publish."devicePushTokens"`,
      );
      expect(legacy.rows[0].n).toBe(3);
    });

    it("rejects a malformed token for new rows", async () => {
      const { rows } = await fixture.pool.query(
        `SELECT id FROM circles_app.users LIMIT 1`,
      );
      await expect(
        fixture.pool.query(
          `INSERT INTO circles_app."devicePushTokens" ("userId","expoPushToken","platform")
           VALUES ($1,'ExpCometshToken[abcdefgh]','ios')`,
          [rows[0].id],
        ),
      ).rejects.toThrow(/device_push_tokens_token_format/);
    });
  },
);
