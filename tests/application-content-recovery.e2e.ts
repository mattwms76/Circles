import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createTRPCClient, httpLink } from "@trpc/client";
import superjson from "superjson";
import { router } from "../server/_core/trpc";
import { accountRouter } from "../server/account-router";
import { createContext } from "../server/_core/context";
import { sdk } from "../server/_core/sdk";
import { resetAccountExportLimiter } from "../server/account-service";
import {
  importApplicationContentArchive,
  exportApplicationContentArchive,
  withApplicationRecoverySource,
  runApplicationRecoveryCli,
  SELECTED_LINEAGE,
} from "../scripts/application-content-recovery.mjs";
import {
  withSyntheticApplicationArchive,
  SYNTHETIC_POST_A,
  SYNTHETIC_POST_B,
} from "../scripts/lib/application-content-synthetic.mjs";
import {
  readContentCatalog,
  sha256,
} from "../scripts/lib/application-content-catalog.mjs";

// ONLY connection plumbing is doubled. Shipped JWT/durable-session validation, request
// context, input validation, account authorization, service queries and PG runtime are real.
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
const childEnv = (): NodeJS.ProcessEnv => ({
  PATH: "/usr/bin:/bin",
  HOME: "/tmp",
  LANG: "C.UTF-8",
  LC_ALL: "C.UTF-8",
  NODE_ENV: "test",
});
function age(args: string[], input?: Buffer) {
  return execFileSync("/usr/bin/age", args, {
    env: childEnv(),
    input,
    maxBuffer: 96 * 1024 * 1024,
    timeout: 120000,
    stdio: ["pipe", "pipe", "pipe"],
  });
}
type ArchiveFixture = Parameters<
  Parameters<typeof withSyntheticApplicationArchive>[1]
>[0];
async function rewrittenArchive(
  fixture: ArchiveFixture,
  name: string,
  mutate: (a: any) => void,
) {
  const original = age(["-d", "-i", fixture.identityFile, fixture.archiveFile]);
  let bytes: Buffer | undefined;
  try {
    const archive = JSON.parse(original.toString("utf8"));
    mutate(archive);
    const recipient = (await fs.readFile(fixture.recipientFile, "utf8")).trim();
    bytes = Buffer.from(JSON.stringify(archive));
    const sealed = age(["-r", recipient], bytes);
    const output = path.join(fixture.root, name + ".age");
    await fs.writeFile(output, sealed, { flag: "wx", mode: 0o600 });
    sealed.fill(0);
    return output;
  } finally {
    original.fill(0);
    bytes?.fill(0);
  }
}

describe.each([16, 17] as const)(
  "source-bound full-row selected-lineage recovery PG%s",
  (major) => {
    let fixture: ArchiveFixture;
    let release: () => void;
    let sourceJob: Promise<void>;
    beforeAll(async () => {
      let ready!: () => void;
      let failed!: (error: unknown) => void;
      const started = new Promise<void>((resolve, reject) => {
        ready = resolve;
        failed = reject;
      });
      const done = new Promise<void>((resolve) => {
        release = resolve;
      });
      sourceJob = withSyntheticApplicationArchive(major, async (value) => {
        fixture = value;
        ready();
        await done;
      }).catch((error: unknown) => {
        failed(error);
        throw error;
      });
      void sourceJob.catch(() => undefined);
      await started;
    }, 120000);
    afterAll(async () => {
      release?.();
      await sourceJob;
      connection.db = null;
    }, 30000);
    const restore = (archiveFile = fixture.archiveFile) =>
      importApplicationContentArchive({
        archiveFile,
        identityFile: fixture.identityFile,
        pgMajor: major,
      });

    it("archives every present declared durable relation, excludes/recreates auth, and retains encrypted private content", async () => {
      expect(fixture.exported.relations).toHaveLength(70);
      expect(fixture.exported.sequences).toBe(42);
      expect(fixture.exported.coverage.missing_declared).toEqual([
        "circles_admin.audit",
        "circles_admin.auth_subjects",
        "circles_admin.entity_state",
        "circles_admin.operators",
        "circles_admin.report_reviews",
        "circles_admin.sessions",
        "circles_admin.settings",
        "circles_admin.supabase_sessions",
      ]);
      expect(fixture.exported.coverage.recreate_empty).toContain(
        "circles_app.applicationSessions",
      );
      expect(
        fixture.exported.relations.find(
          (r) => r.relation === "circles_app.posts",
        )?.rows,
      ).toBe(263);
      const bytes = await fs.readFile(fixture.archiveFile);
      expect(bytes.subarray(0, 22).toString()).toContain(
        "age-encryption.org/v1",
      );
      expect(bytes.includes(Buffer.from(SYNTHETIC_POST_A))).toBe(false);
      expect((await fs.stat(fixture.archiveFile)).mode & 0o077).toBe(0);
    });

    it("restores exact all-row tuples, microseconds, bigint identities, histories, cycles and original ciphertext keys", async () => {
      const report = await importApplicationContentArchive(
        {
          archiveFile: fixture.archiveFile,
          identityFile: fixture.identityFile,
          pgMajor: major,
        },
        async ({ owner, runtime }) => {
          expect(
            (
              await owner.query(
                "SELECT md5(prosrc) AS body_md5 FROM pg_catalog.pg_proc WHERE oid='circles_ops.run_daily_migration_health()'::regprocedure LIMIT 1",
              )
            ).rows[0].body_md5,
          ).toBe("a903f07ed37bb22856dbf48c63ab1916");
          expect(
            (
              await owner.query(
                'SELECT id::text FROM circles_publish."postPublishReceipts" ORDER BY id LIMIT 3',
              )
            ).rows,
          ).toEqual([{ id: "9007199254740993" }, { id: "9007199254740994" }]);
          expect(
            (
              await owner.query(
                "SELECT to_char(\"createdAt\",'YYYY-MM-DD HH24:MI:SS.US') AS created FROM circles_app.posts WHERE id=101 LIMIT 1",
              )
            ).rows[0].created,
          ).toBe("2026-01-02 03:04:05.123456");
          expect(
            (
              await owner.query(
                'SELECT "lastReadMessageId" FROM circles_app."conversationParticipants" WHERE id=72 LIMIT 1',
              )
            ).rows[0].lastReadMessageId,
          ).toBe(81);
          expect(
            (
              await owner.query(
                'SELECT "postId" FROM circles_publish."postPublishReceipts" WHERE id=9007199254740994 LIMIT 1',
              )
            ).rows[0].postId,
          ).toBeNull();
          expect(
            (
              await owner.query(
                "SELECT generation::text FROM circles_auth.security_authorities ORDER BY account_fingerprint LIMIT 2",
              )
            ).rows[0].generation,
          ).toBe("9007199254740993");
          expect(
            (
              await owner.query(
                "SELECT run_id::text,healthy FROM circles_ops.health_runs LIMIT 2",
              )
            ).rows,
          ).toEqual([{ run_id: "9007199254740993", healthy: false }]);
          expect(
            (
              await owner.query(
                "SELECT last_value::text,is_called FROM circles_app.posts_id_seq LIMIT 1",
              )
            ).rows[0],
          ).toEqual({ last_value: "1260", is_called: true });
          expect(
            (
              await owner.query(
                "SELECT last_value::text,is_called FROM circles_app.follows_id_seq LIMIT 1",
              )
            ).rows[0],
          ).toEqual({ last_value: "1", is_called: false });
          expect(
            (
              await owner.query(
                'SELECT count(*)::int AS count FROM circles_app."applicationSessions" LIMIT 1',
              )
            ).rows[0].count,
          ).toBe(0);
          for (const table of [
            "oauth_pending_states",
            "google_flows",
            "google_handoffs",
            "google_deletion_proofs",
          ])
            expect(
              (
                await owner.query(
                  `SELECT count(*)::int AS count FROM circles_auth.${table} LIMIT 1`,
                )
              ).rows[0].count,
            ).toBe(0);
          await expect(
            runtime.query('DELETE FROM circles_app."circleMemberAudit"'),
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            runtime.query("SELECT run_id FROM circles_ops.health_runs LIMIT 1"),
          ).rejects.toMatchObject({ code: "42501" });
          return { observed: false };
        },
      );
      expect(report).toMatchObject({
        full_r5_complete: false,
        exact_catalog_verified: true,
        all_retained_rows_verified: true,
        sequences_verified: 42,
        target_destroyed_on_return: true,
        media: {
          objects: 3,
          references: 11,
          original_keys_verified: true,
          key_material_authenticated: true,
          plaintext_media_written: false,
        },
      });
    });

    it("uses real HTTP → verified Circles session → application authorization → actor-specific restored PG reads", async () => {
      const report = await importApplicationContentArchive(
        {
          archiveFile: fixture.archiveFile,
          identityFile: fixture.identityFile,
          pgMajor: major,
        },
        async ({ db }) => {
          connection.db = db;
          resetAccountExportLimiter();
          const app = express();
          app.use(
            "/api/trpc",
            createExpressMiddleware({ router: httpRouter, createContext }),
          );
          const server = createServer(app);
          try {
            server.listen(0, "127.0.0.1");
            await once(server, "listening");
            const address = server.address();
            if (
              !address ||
              typeof address === "string" ||
              [3000, 8081].includes(address.port)
            )
              throw new Error("Unowned HTTP fixture");
            const origin = `http://127.0.0.1:${address.port}`;
            const client = (token?: string) =>
              createTRPCClient<typeof httpRouter>({
                links: [
                  httpLink({
                    url: origin + "/api/trpc",
                    transformer: superjson,
                    headers: token ? { Authorization: `Bearer ${token}` } : {},
                    fetch: (input, init) =>
                      fetch(input, {
                        ...init,
                        redirect: "error",
                        signal: AbortSignal.timeout(10000),
                      }),
                  }),
                ],
              });
            const a = await sdk.createSessionToken("application-recovery-a", {
              userId: 1,
            });
            const b = await sdk.createSessionToken("application-recovery-b", {
              userId: 2,
            });
            const forged = await sdk.createSessionToken(
              "application-recovery-a",
              { userId: 2 },
            );
            await expect(
              client().account.exportData.mutate({
                section: "posts",
                afterId: 0,
              }),
            ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
            await expect(
              client("synthetic-provider-bearer").account.exportData.mutate({
                section: "posts",
                afterId: 0,
              }),
            ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
            await expect(
              client(forged).account.exportData.mutate({
                section: "posts",
                afterId: 0,
              }),
            ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
            const readA = await client(a).account.exportData.mutate({
              section: "posts",
              afterId: 0,
            });
            const readB = await client(b).account.exportData.mutate({
              section: "posts",
              afterId: 0,
            });
            expect(JSON.stringify(readA)).toContain(SYNTHETIC_POST_A);
            expect(JSON.stringify(readA)).not.toContain(SYNTHETIC_POST_B);
            expect(JSON.stringify(readB)).toContain(SYNTHETIC_POST_B);
            expect(JSON.stringify(readB)).not.toContain(SYNTHETIC_POST_A);
            await expect(
              client(a).account.exportData.mutate({
                section: "circles_ops.health_runs",
                afterId: 0,
              }),
            ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
            await sdk.revokeAllSessions("application-recovery-a");
            await expect(
              client(a).account.exportData.mutate({
                section: "posts",
                afterId: 0,
              }),
            ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
            expect(
              (await client(b).account.exportData.mutate()).account?.id,
            ).toBe(2);
            return {
              observed: true,
              transport: "loopback-real-http-trpc",
              authentication: "shipped-jwt-plus-restored-pg-durable-authority",
              account_isolation: true,
              provider_bearer_rejected: true,
              forged_actor_rejected: true,
              revocation_observed: true,
            };
          } finally {
            server.closeAllConnections();
            if (server.listening)
              await new Promise<void>((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
              );
            connection.db = null;
          }
        },
      );
      expect(report.application.observed).toBe(true);
      expect(report.full_r5_complete).toBe(false);
    });

    it("refuses cross-major owner ACL drift without normalizing PG17 MAINTAIN privileges", async () => {
      await expect(
        importApplicationContentArchive({
          archiveFile: fixture.archiveFile,
          identityFile: fixture.identityFile,
          pgMajor: major === 16 ? 17 : 16,
        }),
      ).rejects.toThrow("content_exact_catalog_drift");
    });

    it("rejects database-resident media bytes that no longer match authenticated original-key ciphertext", async () => {
      const file = await rewrittenArchive(fixture, "bad-db-media", (a) => {
        const table = a.data.relations.find(
          (r: any) => r.relation === "circles_publish.mediaObjects",
        );
        const row = JSON.parse(table.rows[0]);
        row.bytes = "\\x00010203";
        table.rows[0] = JSON.stringify(row);
        table.sha256 = sha256(JSON.stringify(table.rows));
      });
      await expect(restore(file)).rejects.toThrow(
        "content_database_media_ciphertext_drift",
      );
    });

    it("rejects changed lineage before target creation", async () => {
      const file = await rewrittenArchive(fixture, "bad-lineage", (a) => {
        a.lineage.replay[0].sha256 = "0".repeat(64);
      });
      await expect(restore(file)).rejects.toThrow(
        "content_archive_lineage_drift",
      );
    });
    it("rejects changed exact ACL/constraint catalog rather than normalizing definitions", async () => {
      const file = await rewrittenArchive(fixture, "bad-catalog", (a) => {
        a.data.catalog.constraints[0].definition += " ";
        a.data.catalog_sha256 = sha256(JSON.stringify(a.data.catalog));
      });
      await expect(restore(file)).rejects.toThrow(
        "content_exact_catalog_drift",
      );
    });
    it("rejects omitted declared data relation even when its archived row count was zero", async () => {
      const file = await rewrittenArchive(fixture, "missing-relation", (a) => {
        a.data.relations = a.data.relations.filter(
          (r: any) => r.relation !== "circles_app.liveCleanupJobs",
        );
      });
      await expect(restore(file)).rejects.toThrow(
        "content_relation_inventory_drift",
      );
    });
    it("rejects altered row digest and sequence bounds", async () => {
      const rowFile = await rewrittenArchive(fixture, "bad-row", (a) => {
        a.data.relations.find(
          (r: any) => r.relation === "circles_app.posts",
        ).rows[0] += " ";
      });
      await expect(restore(rowFile)).rejects.toThrow(
        "content_row_integrity_failed",
      );
      const seqFile = await rewrittenArchive(fixture, "bad-sequence", (a) => {
        a.data.sequences[0].last_value = "9223372036854775808";
      });
      await expect(restore(seqFile)).rejects.toThrow(
        "content_sequence_state_invalid",
      );
    });
    it("rejects broken FK data even with a recomputed digest and destroys the failed target", async () => {
      const file = await rewrittenArchive(fixture, "bad-fk", (a) => {
        const table = a.data.relations.find(
          (r: any) => r.relation === "circles_app.memberships",
        );
        const row = JSON.parse(table.rows[0]);
        row.userId = 999999;
        table.rows[0] = JSON.stringify(row);
        table.sha256 = sha256(JSON.stringify(table.rows));
      });
      await expect(restore(file)).rejects.toThrow(
        "content_foreign_key_integrity_failed",
      );
    });
    it("rejects preserved-media key drift inside an otherwise re-encrypted archive", async () => {
      const recipient = (
        await fs.readFile(fixture.recipientFile, "utf8")
      ).trim();
      const file = await rewrittenArchive(fixture, "bad-media-key", (a) => {
        const inner = age(
          ["-d", "-i", fixture.identityFile],
          Buffer.from(a.media.base64, "base64"),
        );
        const media = JSON.parse(inner.toString("utf8"));
        media.key_material.dedicated = Buffer.alloc(32, 1).toString("base64");
        media.key_fingerprints.dedicated = sha256(Buffer.alloc(32, 1));
        const serialized = Buffer.from(JSON.stringify(media));
        const resealed = age(["-r", recipient], serialized);
        a.media.base64 = resealed.toString("base64");
        a.media.sha256 = sha256(resealed);
        inner.fill(0);
        serialized.fill(0);
        resealed.fill(0);
      });
      await expect(restore(file)).rejects.toThrow(
        "ciphertext_key_integrity_failed",
      );
    });
    it("rejects public/symlink archives and arbitrary production target fields", async () => {
      const symlink = path.join(fixture.root, "symlink.age");
      await fs.symlink(fixture.archiveFile, symlink);
      await expect(restore(symlink)).rejects.toThrow(
        "content_private_file_invalid",
      );
      await expect(
        importApplicationContentArchive({
          archiveFile: fixture.archiveFile,
          identityFile: fixture.identityFile,
          pgMajor: major,
          targetDsn: "postgresql://production.invalid/db",
        } as any),
      ).rejects.toThrow("content_import_arguments_invalid");
      const bytes = await fs.readFile(fixture.archiveFile);
      bytes[bytes.length - 1] ^= 1;
      const corrupt = path.join(fixture.root, "corrupt.age");
      await fs.writeFile(corrupt, bytes, { mode: 0o600 });
      await expect(restore(corrupt)).rejects.toThrow(
        "content_encryption_tool_failed",
      );
    });
    it("retains exact original source guards, rejecting deparse/reparse AST drift and unknown tables", async () => {
      await withApplicationRecoverySource(
        { pgMajor: major, profile: SELECTED_LINEAGE },
        async (source) => {
          const catalog = await readContentCatalog(source.fixture.owner);
          const constraint = catalog.constraints.find(
            (c) =>
              c.relation === "circleInvites" &&
              c.definition.includes('"maxUses"'),
          )!;
          await source.fixture.owner.query("BEGIN");
          try {
            await source.fixture.owner.query(
              `ALTER TABLE circles_app."circleInvites" DROP CONSTRAINT "${constraint.name}"; ALTER TABLE circles_app."circleInvites" ADD CONSTRAINT "${constraint.name}" ${constraint.definition}`,
            );
            await expect(
              readContentCatalog(source.fixture.owner),
            ).rejects.toThrow("content_accepted_catalog_required");
          } finally {
            await source.fixture.owner.query("ROLLBACK");
          }
          await source.fixture.owner.query(
            "CREATE TABLE circles_app.unsupported_recovery_table(id integer PRIMARY KEY)",
          );
          await expect(
            exportApplicationContentArchive({
              source,
              sourceDirectory: path.join(fixture.root, "objects"),
              keyMaterialFile: path.join(fixture.root, "keys.json"),
              recipientFile: fixture.recipientFile,
              outputFile: path.join(fixture.root, "unsupported.age"),
            }),
          ).rejects.toThrow("content_undeclared_durable_relation");
        },
      );
    });
  },
);

it("requires owned source capability and explicitly refuses unavailable full original lineage", async () => {
  await expect(
    withApplicationRecoverySource(
      { pgMajor: 17, profile: "full" },
      async () => undefined,
    ),
  ).rejects.toThrow("content_full_original_lineage_unavailable");
  await expect(
    exportApplicationContentArchive({
      source: { fixture: {} },
      sourceDirectory: "/private",
      keyMaterialFile: "/private/key",
      recipientFile: "/private/recipient",
      outputFile: "/private/archive.age",
    } as any),
  ).rejects.toThrow("content_export_arguments_invalid");
  const error = vi
    .spyOn(process.stderr, "write")
    .mockImplementation(() => true);
  try {
    expect(
      await runApplicationRecoveryCli([
        "--import-isolated",
        "--target-dsn",
        "postgresql://production.invalid/db",
      ]),
    ).toBe(1);
  } finally {
    error.mockRestore();
  }
});
