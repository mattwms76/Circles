import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startAuthPostgres } from "./helpers/auth-pg-fixture";
import {
  DrizzleApplicationSessionStore,
  fingerprintSessionWatermark,
  type NewApplicationSession,
} from "../server/_core/application-sessions";

// Explicit synthetic local opt-in retained. Database generations replace diagnostic timestamp markers.
const BIN = process.env.CIRCLES_PG17_BIN || "/usr/lib/postgresql/17/bin";
const enabled =
  process.env.CIRCLES_EMAIL_AUTH_LOCAL_PG17 === "1" &&
  existsSync(join(BIN, "initdb"));
const account = { openId: "fixture-actor", appId: "fixture-app" };
const now = Date.now();
let fixture: Awaited<ReturnType<typeof startAuthPostgres>>;
let store: DrizzleApplicationSessionStore;
async function row(
  sessionId: string,
  createdAt: number,
  scope = account,
): Promise<NewApplicationSession> {
  return {
    ...scope,
    sessionId,
    createdAt: new Date(createdAt),
    expiresAt: new Date(now + 12 * 60 * 60 * 1000),
    authOrder: await store.beginAuthentication(),
  };
}

describe.skipIf(!enabled)(
  "email auth v1 actual restricted PG17 durable security order",
  () => {
    beforeAll(async () => {
      fixture = await startAuthPostgres(17);
      store = new DrizzleApplicationSessionStore(async () => fixture.db);
    }, 120_000);
    afterAll(async () => {
      if (fixture) await fixture.stop();
    }, 30_000);

    it("executes revoke-all transaction and rejects old authentication begun earlier while admitting post-revocation proof", async () => {
      const before = await row("before", now - 1000);
      const late = await row("late-old", now - 1);
      const equal = await row("equal", now);
      await store.create(before);
      await store.revokeAll(account, new Date(now));
      for (const session of [late, equal])
        await expect(store.create(session)).rejects.toThrow("superseded");
      expect(await store.findActive(before, new Date(now + 2000))).toBeNull();
      const fresh = await row("fresh", now - 10_000); // Wall clock no longer orders authority.
      await store.create(fresh);
      expect(await store.findActive(fresh, new Date(now + 2000))).toMatchObject(
        { sessionId: fresh.sessionId },
      );
    });
    it("persists a monotonic authority independent of wall-clock rollback and never admits the marker preimage", async () => {
      await store.revokeAll(account, new Date(now + 1000));
      const fingerprint = fingerprintSessionWatermark(account);
      const first = await fixture.runtime.query(
        "SELECT generation::text AS generation FROM circles_auth.security_authorities WHERE account_fingerprint=$1 LIMIT 1",
        [fingerprint],
      );
      await store.revokeAll(account, new Date(now - 1000));
      const second = await fixture.runtime.query(
        "SELECT generation::text AS generation,pending_until FROM circles_auth.security_authorities WHERE account_fingerprint=$1 LIMIT 1",
        [fingerprint],
      );
      expect(second.rows).toHaveLength(1);
      expect(BigInt(second.rows[0].generation)).toBeGreaterThan(
        BigInt(first.rows[0].generation),
      );
      expect(second.rows[0].pending_until).toBeNull();
      expect(
        await store.findActive(
          {
            ...account,
            sessionId: `circles.session-watermark\0${account.openId}\0${account.appId}`,
          },
          new Date(now + 2000),
        ),
      ).toBeNull();
    });
    it("scopes authority and revocation to exactly one account/app binding", async () => {
      const otherAccount = await row("other-account", now, {
        ...account,
        openId: "other",
      });
      const otherApp = await row("other-app", now, {
        ...account,
        appId: "other",
      });
      await store.create(otherAccount);
      await store.create(otherApp);
      await store.revokeAll(account, new Date(now + 2000));
      expect(
        await store.findActive(otherAccount, new Date(now + 3000)),
      ).not.toBeNull();
      expect(
        await store.findActive(otherApp, new Date(now + 3000)),
      ).not.toBeNull();
    });
    it("serializes concurrent revocations without lowering admission authority", async () => {
      const stale = await row("concurrent-old", now + 4500);
      await Promise.all([
        store.revokeAll(account, new Date(now + 5000)),
        store.revokeAll(account, new Date(now + 4000)),
      ]);
      await expect(store.create(stale)).rejects.toThrow("superseded");
      const fresh = await row("concurrent-fresh", now - 5001);
      await store.create(fresh);
      expect(
        await store.findActive(fresh, new Date(now + 6000)),
      ).not.toBeNull();
    });
  },
);
