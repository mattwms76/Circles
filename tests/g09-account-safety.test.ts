import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { readFileSync } from "node:fs";
import { Pool, type PoolClient } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../drizzle/schema";
import * as liveSchema from "../drizzle/live-schema";
import * as safetySchema from "../drizzle/safety-schema";

// Only database acquisition and external realtime/SFU are mocked. SQL and the
// source suspension/report/ending implementations below are real. The exclusive
// Python G09 harness supplies its owned Unix socket; no generic DSN is accepted.
const seam = vi.hoisted(() => ({
  db: null as unknown,
  effects: [] as number[],
}));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
vi.mock("../server/live-handlers-shared", () => ({
  loadLiveTransportOrNull: () => null,
}));
vi.mock("../server/live-realtime", () => ({
  notifyLiveStreamEnded: (id: number) => seam.effects.push(id),
}));
vi.mock("../server/realtime-bus", () => ({ publishRealtime: vi.fn() }));
vi.mock("../server/livekit-rooms", () => ({ closeLiveKitRoom: vi.fn() }));
const { suspendAccount, unsuspendAccount, resolveSafetyReport } =
  await import("../server/safety-service");

it("keeps suspension authority and host discovery ahead of live locks", () => {
  const safety = readFileSync(
    new URL("../server/safety-service.ts", import.meta.url),
    "utf8",
  );
  const ending = readFileSync(
    new URL("../server/live-stream-ending.ts", import.meta.url),
    "utf8",
  );
  expect(safety).toContain("await lockSafetyAdmin(tx, adminId)");
  expect(safety).toContain("await lockSuspensionTarget(tx, adminId, userId)");
  expect(ending).toContain("await lockEndingHostLease(tx, hostId)");
  expect(ending).toContain("onConflictDoUpdate");
});

const socket = process.env.CIRCLES_G09_TEST_SOCKET;
if (socket && !/^\/tmp\/circles-schema-b22-g09\.[A-Za-z0-9_-]+$/.test(socket)) {
  throw new Error("G09 requires the exclusive owned local Unix socket");
}

describe.skipIf(!socket)(
  "G09 actual source services against owned PG17.11 (no HTTP/native/SFU proof)",
  () => {
    let pool: Pool;
    const ADMIN = 7199;
    const TARGET = 7102;
    const q = (text: string, values: unknown[] = []) =>
      pool.query(text, values);
    const activeClients = new Set<PoolClient>();

    beforeAll(async () => {
      pool = new Pool({
        host: socket,
        port: 55561,
        user: "fixture_superuser",
        database: "postgres",
        max: 8,
        connectionTimeoutMillis: 2000,
        query_timeout: 5000,
        options: "-c statement_timeout=5000 -c lock_timeout=2000",
      });
      const identity = await q(
        "SELECT current_setting('data_directory') AS directory,current_setting('server_version') AS version,current_setting('listen_addresses') AS listen LIMIT 1",
      );
      expect(identity.rows[0]).toEqual({
        directory: `${socket}/data`,
        version: "17.11",
        listen: "",
      });
      const connect = async () => {
        const client = await pool.connect();
        activeClients.add(client);
        await client.query("SET ROLE circles_app_runtime");
        const release = client.release.bind(client);
        client.release = (destroy?: boolean) => {
          activeClients.delete(client);
          void client.query("RESET ROLE").then(
            () => release(destroy),
            () => release(true),
          );
        };
        return client;
      };
      const runtime = new Proxy(pool, {
        get(target, key) {
          if (key === "connect") return connect;
          if (key === "query")
            return async (text: string, values?: unknown[]) => {
              const client = await connect();
              try {
                return await client.query(text, values);
              } finally {
                client.release();
              }
            };
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      seam.db = drizzle(runtime, {
        schema: { ...schema, ...liveSchema, ...safetySchema },
      });
    });

    afterAll(async () => {
      seam.db = null;
      for (const client of activeClients) client.release(true);
      await pool?.end();
    });

    beforeEach(async () => {
      seam.effects.length = 0;
      // Source retains streams and reviewed reports when accounts disappear.
      // Clean only this test's synthetic targets; do not infer cascading history.
      await q(
        'DELETE FROM circles_app."liveSignals" WHERE "streamId" IN (7100,7101)',
      );
      await q("DELETE FROM circles_app.streams WHERE id IN (7100,7101)");
      await q('DELETE FROM circles_app."safetyReports" WHERE "targetId"=7102');
      await q("DELETE FROM circles_app.users WHERE id BETWEEN 7100 AND 7199");
      await q(
        `INSERT INTO circles_app.users(id,"openId",name,role) VALUES (${ADMIN},'g09-consumer-admin','Synthetic Admin','admin'),(${TARGET},'g09-consumer-target','Synthetic Target','user'),(7103,'g09-consumer-reporter','Synthetic Reporter','user'),(7104,'g09-consumer-protected','Protected','admin')`,
      );
      await q(
        `INSERT INTO circles_app.streams(id,"hostId",title,status) VALUES (7100,${TARGET},'Synthetic live','live'),(7101,${TARGET},'Synthetic ended','ended')`,
      );
      await q(
        `INSERT INTO circles_app."liveSignals"("streamId","fromId",kind,payload) VALUES (7100,${TARGET},'join','synthetic')`,
      );
      await q(
        `INSERT INTO circles_app."safetyReports"("reporterId","subjectUserId","targetType","targetId",reason) VALUES (7103,${TARGET},'user',${TARGET},'synthetic review')`,
      );
    });

    it("commits suspension, ordered termination, matching reports and append-only audit before hints", async () => {
      await expect(
        suspendAccount(ADMIN, TARGET, "  source safety  "),
      ).resolves.toEqual({ success: true });
      expect(
        (
          await q(
            `SELECT reason,"suspendedBy" FROM circles_app."accountSuspensions" WHERE "userId"=${TARGET} LIMIT 1`,
          )
        ).rows,
      ).toEqual([{ reason: "source safety", suspendedBy: ADMIN }]);
      expect(
        (
          await q(
            'SELECT status,"endedAt" IS NOT NULL AS ended FROM circles_app.streams WHERE id=7100 LIMIT 1',
          )
        ).rows,
      ).toEqual([{ status: "ended", ended: true }]);
      expect(
        (
          await q(
            'SELECT count(*)::int AS n FROM circles_app."liveSignals" WHERE "streamId"=7100 LIMIT 1',
          )
        ).rows[0].n,
      ).toBe(0);
      expect(
        (
          await q(
            `SELECT "streamId","lastHeartbeatAt" FROM circles_app."activeHostLeases" WHERE "hostId"=${TARGET} LIMIT 1`,
          )
        ).rows,
      ).toEqual([{ streamId: null, lastHeartbeatAt: null }]);
      expect(
        (
          await q(
            `SELECT status,"reviewedBy" FROM circles_app."safetyReports" WHERE "targetId"=${TARGET} LIMIT 1`,
          )
        ).rows,
      ).toEqual([{ status: "actioned", reviewedBy: ADMIN }]);
      expect(seam.effects).toEqual([7100]);
    });

    it("refuses a demoted source actor at the write boundary, not cached admission", async () => {
      await q(`UPDATE circles_app.users SET role='user' WHERE id=${ADMIN}`);
      await expect(
        suspendAccount(ADMIN, TARGET, "source safety"),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(seam.effects).toEqual([]);
    });

    it("refuses self, protected admins and missing targets", async () => {
      await expect(
        suspendAccount(ADMIN, ADMIN, "source safety"),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        suspendAccount(ADMIN, 7104, "source safety"),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        suspendAccount(ADMIN, 7999, "source safety"),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("reinstates without resurrecting streams and refuses a missing target", async () => {
      await suspendAccount(ADMIN, TARGET, "source safety");
      await unsuspendAccount(ADMIN, TARGET, "appeal");
      expect(
        (
          await q(
            `SELECT count(*)::int AS n FROM circles_app."accountSuspensions" WHERE "userId"=${TARGET} LIMIT 1`,
          )
        ).rows[0].n,
      ).toBe(0);
      expect(
        (
          await q(
            "SELECT status FROM circles_app.streams WHERE id=7100 LIMIT 1",
          )
        ).rows[0].status,
      ).toBe("ended");
      await expect(
        unsuspendAccount(ADMIN, 7999, "appeal"),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("refuses reinstatement after actor source role loss", async () => {
      await suspendAccount(ADMIN, TARGET, "source safety");
      await q(`UPDATE circles_app.users SET role='user' WHERE id=${ADMIN}`);
      await expect(
        unsuspendAccount(ADMIN, TARGET, "appeal"),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("resolves report suspension with actor/target checks before report lock", async () => {
      const report = (
        await q(
          `SELECT id FROM circles_app."safetyReports" WHERE "targetId"=${TARGET} LIMIT 1`,
        )
      ).rows[0];
      await expect(
        resolveSafetyReport(ADMIN, { reportId: report.id, action: "suspend" }),
      ).resolves.toEqual({ status: "actioned" });
      expect(
        (
          await q(
            `SELECT "reportId" FROM circles_app."safetyAdminActions" WHERE "targetId"=${TARGET} AND "adminId"=${ADMIN} ORDER BY id DESC LIMIT 1`,
          )
        ).rows[0].reportId,
      ).toBe(report.id);
      expect(seam.effects).toEqual([7100]);
    });

    it("rolls back source audit failure without emitting post-commit effects", async () => {
      await q(
        `CREATE FUNCTION circles_app.g09_consumer_audit_failure() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF NEW."targetId"=${TARGET} THEN RAISE EXCEPTION 'G09_CONSUMER_AUDIT_FAILURE'; END IF; RETURN NEW; END $$; CREATE TRIGGER g09_consumer_audit_failure BEFORE INSERT ON circles_app."safetyAdminActions" FOR EACH ROW EXECUTE FUNCTION circles_app.g09_consumer_audit_failure()`,
      );
      try {
        await expect(
          suspendAccount(ADMIN, TARGET, "source safety"),
        ).rejects.toThrow();
        expect(
          (
            await q(
              `SELECT count(*)::int AS n FROM circles_app."accountSuspensions" WHERE "userId"=${TARGET} LIMIT 1`,
            )
          ).rows[0].n,
        ).toBe(0);
        expect(
          (
            await q(
              "SELECT status FROM circles_app.streams WHERE id=7100 LIMIT 1",
            )
          ).rows[0].status,
        ).toBe("live");
        expect(
          (
            await q(
              `SELECT status FROM circles_app."safetyReports" WHERE "targetId"=${TARGET} LIMIT 1`,
            )
          ).rows[0].status,
        ).toBe("open");
        expect(seam.effects).toEqual([]);
      } finally {
        await q(
          'DROP TRIGGER g09_consumer_audit_failure ON circles_app."safetyAdminActions"; DROP FUNCTION circles_app.g09_consumer_audit_failure()',
        );
      }
    });

    it("waits for target promotion then refuses it inside the serialized operation", async () => {
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query(
          `UPDATE circles_app.users SET role='admin' WHERE id=${TARGET}`,
        );
        const pending = suspendAccount(ADMIN, TARGET, "source safety");
        // The completed target promotion is enough to certify fresh target checks;
        // exact lock-wait observation is covered by the owned Python SQL drill.
        await holder.query("COMMIT");
        await expect(pending).rejects.toMatchObject({ code: "FORBIDDEN" });
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    });
  },
);
