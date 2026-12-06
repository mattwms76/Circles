import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  getSourceOperationalStatus,
  SOURCE_OPERATIONAL_MARKERS_SQL,
} from "../server/_core/database-contracts";
import {
  SOURCE_ACTUAL49_CATALOG_SQL,
  SOURCE_ACTUAL49_MARKERS_SQL,
} from "../server/_core/source-operations-contract";
import {
  checkBackendReadiness,
  readinessFromEvidence,
} from "../server/_core/readiness";

vi.mock("../server/db", () => ({ getDb: vi.fn() }));
vi.mock("../server/media-upload-budget-contract", () => ({
  getMediaUploadBudgetStatus: vi.fn(async () => ({ ready: false })),
}));

function fixture(query: ReturnType<typeof vi.fn>) {
  return { $client: { query } } as unknown as NonNullable<
    Parameters<typeof getSourceOperationalStatus>[0]
  >;
}

describe("dirty local actual49 operational successor", () => {
  it("runs fresh exact source metadata after any current marker, without ops grants", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [{ required: true, approved_products_required: false }],
      })
      .mockResolvedValueOnce({ rows: [{ ready: true }] });
    await expect(
      getSourceOperationalStatus(fixture(query), 100),
    ).resolves.toEqual({ required: true, ready: true });
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      SOURCE_OPERATIONAL_MARKERS_SQL,
      SOURCE_ACTUAL49_CATALOG_SQL,
    ]);
    // Preserved source function bodies are quoted metadata, not executed data reads.
    const executableSql = SOURCE_ACTUAL49_CATALOG_SQL.replace(
      /'(?:''|[^'])*'/g,
      "''",
    );
    expect(executableSql).not.toMatch(
      /\b(?:FROM|JOIN)\s+circles_(?:app|auth|identity|admin)\./i,
    );
    expect(SOURCE_ACTUAL49_CATALOG_SQL).not.toContain(
      "source_actual49_catalog_exact()",
    );
    expect(SOURCE_ACTUAL49_MARKERS_SQL).toContain("postVideoPosters");
    expect(SOURCE_ACTUAL49_MARKERS_SQL).toContain("inboxCreatedXid");
    expect(SOURCE_ACTUAL49_MARKERS_SQL).toContain("reaction_type");
  });

  for (const ready of [true, false]) {
    it(`composes current source exactness (${String(ready)}) with backend floor readiness`, async () => {
      const query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              runtime_role: "circles_app_runtime",
              app_table_count: 48,
              oauth_store_ready: true,
              rate_limit_store_ready: true,
              critical_contract_ready: true,
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [{ required: true, approved_products_required: false }],
        })
        .mockResolvedValueOnce({ rows: [{ ready }] });
      const result = await checkBackendReadiness({
        getDatabase: async () => fixture(query),
        databaseDeadlineMs: 100,
        emailAuthEnabled: false,
        describeRateLimitStore: () => ({
          configured: "database",
          fellBackToMemory: false,
        }),
      });
      expect(result.database).toBe(ready);
      expect(result.oauthState).toBe(ready);
      expect(result.ok).toBe(ready);
      expect(query).toHaveBeenCalledTimes(3);
    });
  }

  it("explicit marker absence keeps only legacy floor compatibility, not current coverage", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ required: false, approved_products_required: false }],
    });
    await expect(getSourceOperationalStatus(fixture(query))).resolves.toEqual({
      required: false,
      ready: false,
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(
      readinessFromEvidence({
        runtime_role: "circles_app_runtime",
        app_table_count: 27,
        oauth_store_ready: true,
        rate_limit_store_ready: true,
        critical_contract_ready: true,
      }).ok,
    ).toBe(true);
  });

  for (const value of [undefined, null, 1, "true", true]) {
    it(`fails closed on missing/malformed/current-but-not-exact evidence (${String(value)})`, async () => {
      const query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [{ required: value, approved_products_required: false }],
        })
        .mockResolvedValueOnce({ rows: [{ ready: "true" }] });
      await expect(
        getSourceOperationalStatus(fixture(query), 100),
      ).resolves.toEqual({ required: true, ready: false });
    });
  }

  it("denied/error/deadline evidence returns sanitized failure and does not cache", async () => {
    const query = vi.fn().mockRejectedValue(new Error("private detail"));
    await expect(
      getSourceOperationalStatus(fixture(query), 10),
    ).resolves.toEqual({ required: true, ready: false });
    await expect(getSourceOperationalStatus(null)).resolves.toEqual({
      required: true,
      ready: false,
    });
    const never = vi.fn(() => new Promise(() => {}));
    await expect(
      getSourceOperationalStatus(fixture(never), 5),
    ).resolves.toEqual({ required: true, ready: false });
    query
      .mockResolvedValueOnce({
        rows: [{ required: true, approved_products_required: false }],
      })
      .mockResolvedValueOnce({ rows: [{ ready: true }] });
    await expect(
      getSourceOperationalStatus(fixture(query), 100),
    ).resolves.toEqual({ required: true, ready: true });
  });

  it("same generated catalog predicate backs owner-only0061 and app runtime checking", () => {
    const migration = readFileSync(
      "operations/migrations/0061_circles_source_actual49_operations.sql",
      "utf8",
    );
    expect(migration).toContain(SOURCE_ACTUAL49_CATALOG_SQL);
    expect(migration).toContain(
      "CREATE FUNCTION circles_ops.source_actual49_catalog_exact()",
    );
    expect(migration).not.toMatch(/^CREATE OR REPLACE/m);
    expect(migration).not.toMatch(
      /cron\.schedule|ALTER\s+POLICY|ALTER\s+TABLE|GRANT\s+/i,
    );
    expect(migration).toContain("actual49 source operational catalog refused");
  });

  it("keeps the identity revocation and old hold allowances exact, marker-selected and source-only", () => {
    expect(SOURCE_ACTUAL49_CATALOG_SQL).toContain("columnPrivilegesRemoved");
    expect(SOURCE_ACTUAL49_CATALOG_SQL).toContain(
      "p.proname='source_user_id_for_open_id'",
    );
    expect(SOURCE_ACTUAL49_CATALOG_SQL).toContain("'source',p.prosrc");
    expect(SOURCE_ACTUAL49_CATALOG_SQL).toContain("'acl',");
    expect(SOURCE_ACTUAL49_CATALOG_SQL).toContain(
      "circles_admin_native_exec_contenttakedowns",
    );
    expect(SOURCE_ACTUAL49_CATALOG_SQL).toContain(
      "circles_admin_native_exec_moderationappeals",
    );
    expect(SOURCE_ACTUAL49_CATALOG_SQL).toContain("NOT rolbypassrls");
    expect(SOURCE_ACTUAL49_CATALOG_SQL).not.toMatch(/\b(?:GRANT|REVOKE)\s+/i);
  });
});
