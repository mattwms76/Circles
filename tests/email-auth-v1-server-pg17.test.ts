import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as coreSchema from "../drizzle/schema";
import * as liveSchema from "../drizzle/live-schema";
import * as sessionSchema from "../drizzle/session-schema";
import * as activitySchema from "../drizzle/activity-schema";
import * as moderationSchema from "../drizzle/moderation-schema";
import * as mediaSchema from "../drizzle/media-upload-budget-schema";
import * as receiptSchema from "../drizzle/post-publish-receipt-schema";
import * as storiesSchema from "../drizzle/stories-schema";
import * as memberFeaturesSchema from "../drizzle/member-features-schema";
import { RuntimeRolePool } from "../server/runtime-role-pool";
import {
  DrizzleApplicationSessionStore,
  fingerprintSessionWatermark,
  type NewApplicationSession,
} from "../server/_core/application-sessions";

// Explicit opt-in only. This creates a fresh cluster, never reads a connection
// string, and can only contact its own loopback random-port synthetic fixture.
// Uses the same PostgreSQL 17 location as hosted CI; CIRCLES_PG17_BIN overrides it.
const BIN = process.env.CIRCLES_PG17_BIN || "/usr/lib/postgresql/17/bin";
const enabled =
  process.env.CIRCLES_EMAIL_AUTH_LOCAL_PG17 === "1" &&
  existsSync(join(BIN, "initdb"));
const schema = {
  ...coreSchema,
  ...liveSchema,
  ...sessionSchema,
  ...activitySchema,
  ...moderationSchema,
  ...mediaSchema,
  ...receiptSchema,
  ...storiesSchema,
  ...memberFeaturesSchema,
};
const account = { openId: "fixture-actor", appId: "fixture-app" };
const now = Date.now();
let root = "";
let data = "";
let started = false;
let admin: Pool | undefined;
let runtime: RuntimeRolePool | undefined;
let store: DrizzleApplicationSessionStore;
let database: ReturnType<typeof makeDatabase>;
function makeDatabase(pool: RuntimeRolePool) {
  return drizzle(pool, { schema });
}
function run(name: string, args: string[]) {
  execFileSync(join(BIN, name), args, { timeout: 30000, stdio: "pipe" });
}
function row(
  sessionId: string,
  createdAt: number,
  scope = account,
): NewApplicationSession {
  return {
    ...scope,
    sessionId,
    createdAt: new Date(createdAt),
    expiresAt: new Date(now + 12 * 60 * 60 * 1000),
  };
}
async function cleanup() {
  try {
    await runtime?.end();
  } finally {
    try {
      await admin?.end();
    } finally {
      if (started) {
        const lines = readFileSync(join(data, "postmaster.pid"), "utf8").split(
          "\n",
        );
        const command = readFileSync(`/proc/${lines[0]}/cmdline`, "utf8").split(
          "\0",
        );
        // pg_ctl resolves symlinks before launching postgres, so compare the
        // resolved executable; the ownership guarantee is otherwise unchanged.
        const executable = command[0] ? realpathSync(command[0]) : "";
        if (
          lines[1] !== data ||
          !command.includes(data) ||
          executable !== realpathSync(join(BIN, "postgres"))
        )
          throw new Error("Owned fixture shutdown unconfirmed");
        run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
        started = false;
      }
      if (root) rmSync(root, { recursive: true, force: true });
    }
  }
}

describe.skipIf(!enabled)(
  "email auth v1 real restricted PostgreSQL 17 watermark SQL",
  () => {
    beforeAll(async () => {
      root = mkdtempSync(join(tmpdir(), "circles-email-v1-watermark-pg17-"));
      data = join(root, "data");
      const listener = createServer();
      await new Promise<void>((resolve) =>
        listener.listen(0, "127.0.0.1", resolve),
      );
      const address = listener.address();
      if (!address || typeof address === "string")
        throw new Error("Fixture port unavailable");
      const port = address.port;
      expect([3000, 8081]).not.toContain(port);
      await new Promise<void>((resolve) => listener.close(() => resolve()));
      run("initdb", [
        "-D",
        data,
        "-A",
        "trust",
        "-U",
        "postgres",
        "--no-locale",
        "--encoding=UTF8",
      ]);
      // Mark ownership before pg_ctl's acknowledgement; retain failed cleanup evidence.
      started = true;
      run("pg_ctl", [
        "-D",
        data,
        "-l",
        join(root, "postgres.log"),
        "-o",
        `-h 127.0.0.1 -p ${port} -k ${root} -c statement_timeout=8000`,
        "-w",
        "start",
      ]);
      admin = new Pool({
        host: "127.0.0.1",
        port,
        user: "postgres",
        database: "postgres",
      });
      const version = await admin.query<{ version: string }>(
        "SELECT current_setting('server_version_num') AS version LIMIT 1",
      );
      expect(Number(version.rows[0]?.version)).toBeGreaterThanOrEqual(170000);
      expect(Number(version.rows[0]?.version)).toBeLessThan(180000);
      await admin.query(`
      CREATE ROLE circles_app_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
      CREATE SCHEMA circles_app;
      CREATE TABLE circles_app."applicationSessions" (
        "sessionFingerprint" varchar(64) PRIMARY KEY,
        "userOpenId" varchar(64) NOT NULL,
        "appId" varchar(128) NOT NULL,
        "expiresAt" timestamptz NOT NULL,
        "revokedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE circles_app."applicationSessions" ENABLE ROW LEVEL SECURITY;
      CREATE POLICY fixture_runtime ON circles_app."applicationSessions" TO circles_app_runtime USING (true) WITH CHECK (true);
      GRANT USAGE ON SCHEMA circles_app TO circles_app_runtime;
      GRANT SELECT, INSERT, UPDATE, DELETE ON circles_app."applicationSessions" TO circles_app_runtime;
    `);
      runtime = new RuntimeRolePool({
        host: "127.0.0.1",
        port,
        user: "postgres",
        database: "postgres",
        max: 4,
      });
      database = makeDatabase(runtime);
      store = new DrizzleApplicationSessionStore(async () => database);
    }, 60000);
    afterAll(cleanup, 30000);

    it("executes revoke-all transaction and rejects old rows inserted later while admitting post-watermark rows", async () => {
      const before = row("before", now - 1000);
      await store.create(before);
      await store.revokeAll(account, new Date(now));
      const late = row("late-old", now - 1);
      const equal = row("equal", now);
      const fresh = row("fresh", now + 1);
      for (const session of [late, equal, fresh]) await store.create(session);
      for (const session of [before, late, equal])
        expect(
          await store.findActive(session, new Date(now + 2000)),
        ).toBeNull();
      expect(await store.findActive(fresh, new Date(now + 2000))).toMatchObject(
        { sessionId: fresh.sessionId },
      );
    });
    it("upserts a permanently revoked, monotonic marker with 13-hour guarding lifetime", async () => {
      await store.revokeAll(account, new Date(now + 1000));
      await store.revokeAll(account, new Date(now - 1000));
      const markers = await database
        .select({
          createdAt: sessionSchema.applicationSessions.createdAt,
          revokedAt: sessionSchema.applicationSessions.revokedAt,
          expiresAt: sessionSchema.applicationSessions.expiresAt,
        })
        .from(sessionSchema.applicationSessions)
        .where(
          eq(
            sessionSchema.applicationSessions.sessionFingerprint,
            fingerprintSessionWatermark(account),
          ),
        )
        .limit(1);
      expect(markers).toHaveLength(1);
      expect(markers[0]?.createdAt.getTime()).toBe(now + 1000);
      expect(markers[0]?.revokedAt?.getTime()).toBe(now + 1000);
      expect(markers[0]?.expiresAt.getTime()).toBe(
        now + 1000 + 13 * 60 * 60 * 1000,
      );
      // Even a caller passing the marker preimage to findActive cannot admit it.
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
    it("scopes markers and updates to exactly one account/app binding", async () => {
      const otherAccount = row("other-account", now, {
        ...account,
        openId: "other",
      });
      const otherApp = row("other-app", now, { ...account, appId: "other" });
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
    it("serializes concurrent upserts without lowering admission authority", async () => {
      await Promise.all([
        store.revokeAll(account, new Date(now + 5000)),
        store.revokeAll(account, new Date(now + 4000)),
      ]);
      const stale = row("concurrent-old", now + 4500);
      const fresh = row("concurrent-fresh", now + 5001);
      await store.create(stale);
      await store.create(fresh);
      expect(await store.findActive(stale, new Date(now + 6000))).toBeNull();
      expect(
        await store.findActive(fresh, new Date(now + 6000)),
      ).not.toBeNull();
    });
  },
);
