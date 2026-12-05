import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createTRPCClient, httpLink } from "@trpc/client";
import superjson from "superjson";
import type { Client } from "pg";
import type { RuntimeRolePool } from "../server/runtime-role-pool";
import {
  withCurrentFeaturePostgres,
  CURRENT_FEATURE_MIGRATIONS,
} from "../tests/helpers/release-current-pg-fixture";
import { FOUNDATION_READINESS_SQL } from "../shared/database-foundation-contract.mjs";
import { MANDATORY_COLUMNS_READINESS_SQL } from "../shared/database-mandatory-contract.mjs";
import { DATABASE_READINESS_SQL } from "../server/_core/database-contracts";
import {
  applicationTablesAreSecured,
  REQUIRED_APPLICATION_TABLES,
  REQUIRED_TABLE_DML,
} from "../scripts/recover-api.mjs";
import { replayLocalFixtureMigration } from "../tests/helpers/migration-chain";
import { router } from "../server/_core/trpc";
import { accountRouter } from "../server/account-router";
import { createContext } from "../server/_core/context";
import { sdk } from "../server/_core/sdk";
import {
  exportAccountData,
  resetAccountExportLimiter,
} from "../server/account-service";

// Connection ownership ONLY is replaced. Context, JWT verification, durable sessions, SQL,
// router validation, authorization and serialization are genuine shipped implementation.
const connection = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", async (original) => {
  const actual = await original<typeof import("../server/db")>();
  return {
    ...actual,
    getDb: async () => connection.db,
    getUserByOpenId: (openId: string) =>
      actual.getUserByOpenId(
        openId,
        async () => connection.db as Awaited<ReturnType<typeof actual.getDb>>,
      ),
  };
});
const httpRouter = router({ account: accountRouter });
const capability = () => randomBytes(32).toString("base64url");

describe.each([16, 17] as const)(
  "current application-feature SQL and real HTTP account regression PG%s (no provider activation)",
  (major) => {
    let owner: Client;
    let runtime: RuntimeRolePool;
    let server: Server;
    let origin: string;
    let release!: () => void;
    let fixtureJob: Promise<void>;
    let tokens: Record<number, string>;
    const client = (actor: number | null, bearer?: string) =>
      createTRPCClient<typeof httpRouter>({
        links: [
          httpLink({
            url: origin + "/api/trpc",
            transformer: superjson,
            headers:
              actor === null
                ? {}
                : { Authorization: `Bearer ${bearer ?? tokens[actor]}` },
            fetch: (input, init) =>
              fetch(input, {
                ...init,
                redirect: "error",
                signal: AbortSignal.timeout(10000),
              }),
          }),
        ],
      });
    beforeAll(async () => {
      let ready!: () => void;
      let failed!: (error: unknown) => void;
      const started = new Promise<void>((resolve, reject) => {
        ready = resolve;
        failed = reject;
      });
      const closed = new Promise<void>((resolve) => {
        release = resolve;
      });
      fixtureJob = withCurrentFeaturePostgres(major, async (fixture) => {
        owner = fixture.owner;
        runtime = fixture.runtime;
        connection.db = fixture.db;
        const app = express();
        app.use(
          "/api/trpc",
          createExpressMiddleware({ router: httpRouter, createContext }),
        );
        server = createServer(app);
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const address = server.address();
        if (
          !address ||
          typeof address === "string" ||
          [3000, 8081].includes(address.port)
        )
          throw new Error("Invalid fixture listener");
        origin = `http://127.0.0.1:${address.port}`;
        ready();
        await closed;
      }).catch((error: unknown) => {
        failed(error);
        throw error;
      });
      // Attach a handler immediately so startup failure cannot become an unhandled rejection.
      void fixtureJob.catch(() => undefined);
      await started;
    }, 120000);
    afterAll(async () => {
      try {
        if (server) {
          server.closeAllConnections();
          await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          );
        }
      } finally {
        connection.db = null;
        release?.();
        await fixtureJob;
      }
    }, 30000);
    beforeEach(async () => {
      resetAccountExportLimiter();
      await owner.query(
        'TRUNCATE circles_app.users,circles_app."applicationSessions",circles_auth.security_authorities,circles_auth.provider_erasure_receipts CASCADE',
      );
      await owner.query(
        `INSERT INTO circles_app.users(id,"openId",email,name) VALUES (1,'release-synthetic-a','a@example.invalid','Actor A'),(2,'release-synthetic-b','b@example.invalid','Actor B'); INSERT INTO circles_app.posts(id,"authorId",text) VALUES (1,1,'private fixture A'),(2,2,'private fixture B')`,
      );
      tokens = {
        1: await sdk.createSessionToken("release-synthetic-a", { userId: 1 }),
        2: await sdk.createSessionToken("release-synthetic-b", { userId: 2 }),
      };
    });
    it("replays every accepted feature successor and requires actual complete mandatory/runtime catalog", async () => {
      expect(CURRENT_FEATURE_MIGRATIONS).toContain(
        "operations/migrations/0065_circles_categories_invites.sql",
      );
      const result = await runtime.query(
        `SELECT ${FOUNDATION_READINESS_SQL} AS foundation, ${MANDATORY_COLUMNS_READINESS_SQL} AS mandatory LIMIT 1`,
      );
      expect(result.rows[0]).toEqual({ foundation: true, mandatory: true });
      expect(
        (await runtime.query(DATABASE_READINESS_SQL)).rows[0],
      ).toMatchObject({
        runtime_role: "circles_app_runtime",
        critical_contract_ready: true,
        oauth_store_ready: true,
        rate_limit_store_ready: true,
      });
    });
    it("revocation, provider bearer and forged actor binding cannot authorize export", async () => {
      await expect(
        client(null).account.exportData.mutate(),
      ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
      await expect(
        client(
          1,
          "synthetic-provider-bearer-not-circles-session",
        ).account.exportData.mutate(),
      ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
      const forged = await sdk.createSessionToken("release-synthetic-a", {
        userId: 2,
      });
      await expect(
        client(1, forged).account.exportData.mutate(),
      ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
      await sdk.revokeAllSessions("release-synthetic-a");
      await expect(client(1).account.exportData.mutate()).rejects.toMatchObject(
        { data: { code: "UNAUTHORIZED" } },
      );
      expect((await client(2).account.exportData.mutate()).account?.id).toBe(2);
    });
    it("actual export continuation remains actor-specific, bounded and cannot name private relations or change cursor type", async () => {
      const first = await exportAccountData(1, {}, 1);
      expect(first.posts.map((post) => post.text)).toEqual([
        "private fixture A",
      ]);
      const a = await client(1).account.exportData.mutate({
        section: "posts",
        afterId: 0,
      });
      const b = await client(2).account.exportData.mutate({
        section: "posts",
        afterId: 0,
      });
      expect(JSON.stringify(a)).toContain("private fixture A");
      expect(JSON.stringify(a)).not.toContain("private fixture B");
      expect(JSON.stringify(b)).toContain("private fixture B");
      expect(JSON.stringify(b)).not.toContain("private fixture A");
      await expect(
        client(1).account.exportData.mutate({
          section: "circles_auth.google_flows",
          afterId: 0,
        }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      await expect(
        client(1).account.exportData.mutate({ section: "posts" }),
      ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
      await expect(
        client(1).account.exportData.mutate({
          section: "posts",
          afterId: "forged-cursor",
        }),
      ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    });
    it("deletion confirmation, foreign email and caller actor injection never delete either account", async () => {
      for (const input of [
        { confirm: "delete", confirmEmail: "a@example.invalid" },
        { confirm: "DELETE", confirmEmail: "b@example.invalid" },
        { confirm: "DELETE", confirmEmail: "a@example.invalid", userId: 2 },
      ]) {
        await expect(
          client(1).account.delete.mutate(
            input as { confirm: "DELETE"; confirmEmail: string },
          ),
        ).rejects.toThrow();
        expect(
          (
            await owner.query(
              "SELECT id FROM circles_app.users ORDER BY id LIMIT 3",
            )
          ).rows,
        ).toEqual([{ id: 1 }, { id: 2 }]);
      }
    });
    it("one-use Google deletion proof is actor/immutable-subject bound and receipt is progress-only after durable cascade", async () => {
      await owner.query(
        "INSERT INTO circles_identity.google_subjects(issuer,subject,user_id) VALUES ('https://accounts.google.com','release-sub-a',1)",
      );
      const { fingerprintAuthCapability } =
        await import("../server/provider-erasure");
      const proof = capability();
      await owner.query(
        "INSERT INTO circles_auth.google_deletion_proofs(proof_fingerprint,user_id,issuer,subject,expires_at) VALUES ($1,1,'https://accounts.google.com','release-sub-a',clock_timestamp()+interval '2 minutes')",
        [fingerprintAuthCapability(proof)],
      );
      await expect(
        client(2).account.delete.mutate({
          confirm: "DELETE",
          googleDeletionProof: proof,
        }),
      ).rejects.toThrow();
      const result = await client(1).account.delete.mutate({
        confirm: "DELETE",
        googleDeletionProof: proof,
      });
      expect(result.erasureReceipt).toMatchObject({
        localDeleted: true,
        upstream: "unavailable",
      });
      expect(result.providerErased).toBe(false);
      await expect(client(1).account.exportData.mutate()).rejects.toMatchObject(
        { data: { code: "UNAUTHORIZED" } },
      );
      const progress = await client(null).account.erasureStatus.mutate({
        receipt: result.erasureReceipt.receipt,
      });
      expect(JSON.stringify(progress)).not.toContain("release-sub-a");
      expect(JSON.stringify(progress)).not.toContain("a@example.invalid");
      await expect(
        client(null).account.erasureStatus.mutate({ receipt: capability() }),
      ).rejects.toThrow();
      expect((await client(2).account.exportData.mutate()).account?.id).toBe(2);
    });
    it("grant or durable table drift fails core readiness without relaxing policies or granting audit mutation", async () => {
      const observed = async () =>
        (
          await owner.query({
            text: `SELECT c.relname AS table_name,c.relrowsecurity AS rls_enabled,${["select", "insert", "update", "delete", "truncate", "references", "trigger"].map((p) => `has_table_privilege('circles_app_runtime',c.oid,'${p.toUpperCase()}') AS can_${p}`).join(",")} FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_app' AND c.relname=ANY($1::text[]) ORDER BY c.relname LIMIT 100`,
            values: [REQUIRED_APPLICATION_TABLES],
          })
        ).rows;
      const before = await observed();
      // Approved 0045/0060 source grants include retention/source UPDATE. The contract matches
      // actual ACLs; no grants are normalized, and forbidden audit mutation still fails below.
      const drift = before.filter((row) =>
        ["SELECT", "INSERT", "UPDATE", "DELETE"].some(
          (p) =>
            row[`can_${p.toLowerCase()}`] !==
            REQUIRED_TABLE_DML[
              row.table_name as keyof typeof REQUIRED_TABLE_DML
            ].includes(p),
        ),
      );
      expect(drift.map((row) => row.table_name)).toEqual([]);
      expect(applicationTablesAreSecured(before)).toBe(true);
      expect(
        before.find((row) => row.table_name === "circleMemberAudit"),
      ).toMatchObject({
        can_select: true,
        can_insert: true,
        can_update: false,
        can_delete: false,
      });
      await owner.query("BEGIN");
      try {
        await owner.query(
          'GRANT DELETE ON circles_app."circleMemberAudit" TO circles_app_runtime',
        );
        const changed = await observed();
        expect(
          changed.find((row) => row.table_name === "circleMemberAudit")
            ?.can_delete,
        ).toBe(true);
        expect(applicationTablesAreSecured(changed)).toBe(false);
      } finally {
        await owner.query("ROLLBACK");
      }
      await owner.query("BEGIN");
      try {
        await owner.query(
          "ALTER TABLE circles_auth.provider_erasure_jobs RENAME TO missing_jobs",
        );
        expect(
          (
            await owner.query(
              `SELECT ${MANDATORY_COLUMNS_READINESS_SQL} AS ready LIMIT 1`,
            )
          ).rows[0].ready,
        ).toBe(false);
      } finally {
        await owner.query("ROLLBACK");
      }
      await expect(
        runtime.query('DELETE FROM circles_app."circleMemberAudit"'),
      ).rejects.toMatchObject({ code: "42501" });
    });
    it("historical 0022 candidate fails closed atomically against the current 0015 integer primary key", async () => {
      const before = (
        await owner.query(
          "SELECT pg_get_constraintdef(oid) AS definition FROM pg_catalog.pg_constraint WHERE conrelid='circles_publish.\"postPublishReceipts\"'::regclass AND contype='p' LIMIT 1",
        )
      ).rows;
      try {
        await expect(
          replayLocalFixtureMigration(
            owner,
            "operations/migrations/0022_circles_publish_receipt_primary_key.sql",
          ),
        ).rejects.toThrow("incompatible existing primary key");
      } finally {
        await owner.query("ROLLBACK");
      }
      expect(
        (
          await owner.query(
            "SELECT pg_get_constraintdef(oid) AS definition FROM pg_catalog.pg_constraint WHERE conrelid='circles_publish.\"postPublishReceipts\"'::regclass AND contype='p' LIMIT 1",
          )
        ).rows,
      ).toEqual(before);
    });
  },
);
