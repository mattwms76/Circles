import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import type { QueryResult } from "pg";
import { describe, expect, it, vi } from "vitest";
import { databaseSchema } from "../server/db";
import { RuntimeRolePool } from "../server/runtime-role-pool";
import {
  getSourceOperationalStatus,
  SOURCE_OPERATIONAL_MARKERS_SQL,
} from "../server/_core/database-contracts";
import {
  APPROVED_PRODUCTS_CATALOG_SQL,
  APPROVED_PRODUCTS_MARKERS_SQL,
  APPROVED_PRODUCTS_READINESS_SQL,
  APPROVED_PRODUCTS_FUNCTION_PROSRC_SHA256,
} from "../server/_core/approved-products-operations-contract";
import {
  SOURCE_ACTUAL49_CATALOG_SQL,
  SOURCE_ACTUAL49_MARKERS_SQL,
} from "../server/_core/source-operations-contract";
import {
  checkBackendReadiness,
  publicReadinessFromStatus,
} from "../server/_core/readiness";

vi.mock("../server/media-upload-budget-contract", () => ({
  getMediaUploadBudgetStatus: vi.fn(async () => ({ ready: false })),
}));

function fixture() {
  // Real typed Drizzle/RuntimeRolePool object, query-only unit seam; no connection is acquired.
  const pool = new RuntimeRolePool({ max: 1 });
  const query =
    vi.fn<(sql: unknown) => Promise<QueryResult<Record<string, unknown>>>>();
  vi.spyOn(pool, "query").mockImplementation((sql) => query(sql));
  const db = drizzle(pool, { schema: databaseSchema });
  return { db, query, pool };
}
function result(rows: Record<string, unknown>[]) {
  return { rows, command: "SELECT", rowCount: rows.length, oid: 0, fields: [] };
}

describe("approved-products operational whole-successor readiness (unit query seams)", () => {
  it("preserves old predicates and selects the complete product contract before old fallback", async () => {
    const { db, query, pool } = fixture();
    query.mockResolvedValueOnce(
      result([{ required: true, approved_products_required: true }]),
    );
    query.mockResolvedValueOnce(result([{ ready: true }]));
    await expect(getSourceOperationalStatus(db, 100)).resolves.toEqual({
      required: true,
      ready: true,
    });
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      SOURCE_OPERATIONAL_MARKERS_SQL,
      APPROVED_PRODUCTS_READINESS_SQL,
    ]);
    expect(SOURCE_OPERATIONAL_MARKERS_SQL).toContain(
      SOURCE_ACTUAL49_MARKERS_SQL,
    );
    expect(SOURCE_OPERATIONAL_MARKERS_SQL).toContain(
      APPROVED_PRODUCTS_MARKERS_SQL,
    );
    await pool.end();
  });
  it("keeps exact old actual49 when product markers are explicitly absent", async () => {
    const { db, query, pool } = fixture();
    query.mockResolvedValueOnce(
      result([{ required: true, approved_products_required: false }]),
    );
    query.mockResolvedValueOnce(result([{ ready: true }]));
    await expect(getSourceOperationalStatus(db)).resolves.toEqual({
      required: true,
      ready: true,
    });
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      SOURCE_OPERATIONAL_MARKERS_SQL,
      SOURCE_ACTUAL49_CATALOG_SQL,
    ]);
    await pool.end();
  });
  it("allows only legacy compatibility for explicit absence of both marker sets", async () => {
    const { db, query, pool } = fixture();
    query.mockResolvedValueOnce(
      result([{ required: false, approved_products_required: false }]),
    );
    await expect(getSourceOperationalStatus(db)).resolves.toEqual({
      required: false,
      ready: false,
    });
    expect(query).toHaveBeenCalledTimes(1);
    await pool.end();
  });
  for (const marker of [undefined, null, 0, 1, "true", "false"]) {
    it(`refuses missing/malformed product selector ${String(marker)}`, async () => {
      const { db, query, pool } = fixture();
      query.mockResolvedValueOnce(
        result([{ required: false, approved_products_required: marker }]),
      );
      await expect(getSourceOperationalStatus(db)).resolves.toEqual({
        required: true,
        ready: false,
      });
      expect(query).toHaveBeenCalledTimes(1);
      await pool.end();
    });
  }
  for (const ready of [undefined, null, false, 0, 1, "true"]) {
    it(`never substitutes old health for unavailable/malformed new evidence ${String(ready)}`, async () => {
      const { db, query, pool } = fixture();
      query.mockResolvedValueOnce(
        result([{ required: false, approved_products_required: true }]),
      );
      query.mockResolvedValueOnce(result([{ ready }]));
      await expect(getSourceOperationalStatus(db)).resolves.toEqual({
        required: true,
        ready: false,
      });
      expect(query.mock.calls[1]?.[0]).toBe(APPROVED_PRODUCTS_READINESS_SQL);
      await pool.end();
    });
  }
  it("fails closed on missing DB and query errors, sanitizes details, and has no success cache", async () => {
    await expect(getSourceOperationalStatus(null)).resolves.toEqual({
      required: true,
      ready: false,
    });
    const { db, query, pool } = fixture();
    query.mockRejectedValueOnce(new Error("private fixture-only detail"));
    await expect(getSourceOperationalStatus(db)).resolves.toEqual({
      required: true,
      ready: false,
    });
    query.mockResolvedValueOnce(
      result([{ required: true, approved_products_required: true }]),
    );
    query.mockResolvedValueOnce(result([{ ready: true }]));
    await expect(getSourceOperationalStatus(db)).resolves.toEqual({
      required: true,
      ready: true,
    });
    query.mockResolvedValueOnce(
      result([{ required: true, approved_products_required: true }]),
    );
    query.mockResolvedValueOnce(result([{ ready: false }]));
    await expect(getSourceOperationalStatus(db)).resolves.toEqual({
      required: true,
      ready: false,
    });
    await pool.end();
  });
  it("bounds a never-resolving marker query", async () => {
    const { db, query, pool } = fixture();
    query.mockImplementationOnce(() => new Promise(() => {}));
    await expect(getSourceOperationalStatus(db, 5)).resolves.toEqual({
      required: true,
      ready: false,
    });
    await pool.end();
  });
  for (const ready of [true, false]) {
    it(`composes complete product result ${String(ready)} with database and OAuth floor without public metadata leakage`, async () => {
      const { db, query, pool } = fixture();
      query.mockResolvedValueOnce(
        result([
          {
            runtime_role: "circles_app_runtime",
            app_table_count: 48,
            oauth_store_ready: true,
            rate_limit_store_ready: true,
            critical_contract_ready: true,
          },
        ]),
      );
      query.mockResolvedValueOnce(
        result([{ required: true, approved_products_required: true }]),
      );
      query.mockResolvedValueOnce(result([{ ready }]));
      const status = await checkBackendReadiness({
        getDatabase: async () => db,
        databaseDeadlineMs: 100,
        emailAuthEnabled: false,
        describeRateLimitStore: () => ({
          configured: "database",
          fellBackToMemory: false,
        }),
      });
      expect(status.ok).toBe(ready);
      expect(status.database).toBe(ready);
      expect(status.oauthState).toBe(ready);
      expect(Object.keys(publicReadinessFromStatus(status)).sort()).toEqual([
        "liveReady",
        "liveRelay",
        "mediaUploadBudget",
        "mediaUploadReady",
        "ok",
        "rateLimitStore",
      ]);
      expect(query).toHaveBeenCalledTimes(3);
      await pool.end();
    });
  }
  it("embeds the identical exact catalog predicate in new0063 and requires an additional exact owner-only seal at runtime", () => {
    const migration = readFileSync(
      "operations/migrations/0063_circles_approved_products_operations.sql",
      "utf8",
    );
    expect(migration).toContain(APPROVED_PRODUCTS_CATALOG_SQL);
    expect(migration).toContain(
      "CREATE FUNCTION circles_ops.approved_products_catalog_exact()",
    );
    expect(migration.replace(/^--[^\n]*$/gm, "")).not.toMatch(
      /CREATE OR REPLACE FUNCTION|cron\.schedule|ALTER\s+TABLE|ALTER\s+POLICY|GRANT\s+/i,
    );
    expect(APPROVED_PRODUCTS_READINESS_SQL).toContain(
      APPROVED_PRODUCTS_CATALOG_SQL,
    );
    expect(APPROVED_PRODUCTS_READINESS_SQL).toContain(
      APPROVED_PRODUCTS_FUNCTION_PROSRC_SHA256,
    );
    expect(APPROVED_PRODUCTS_READINESS_SQL).toContain("a.grantor<>p.proowner");
    expect(APPROVED_PRODUCTS_READINESS_SQL).toContain("p.proisstrict");
    expect(APPROVED_PRODUCTS_READINESS_SQL).toContain(
      "p.proname='approved_products_catalog_exact')=1",
    );
    // Stored function source appears only as hashes, never executable source row reads.
    const executableSql = APPROVED_PRODUCTS_CATALOG_SQL.replace(
      /'(?:''|[^'])*'/g,
      "''",
    );
    expect(executableSql).not.toMatch(
      /\b(?:FROM|JOIN)\s+circles_(?:app|auth|identity|admin)\./i,
    );
    expect(APPROVED_PRODUCTS_CATALOG_SQL).not.toContain(
      "generated loose allowances",
    );
  });
  it("treats either field or any approved helper/origin/role as a partial-install marker", () => {
    for (const marker of [
      "operatorVerified",
      "paused",
      "claim_origin",
      "read_mobile_report_review_threshold_v1",
      "native_user_set_verification",
      "native_circle_set_paused",
      "review_handoff_has_valid_provider_session",
      "native_assert_product_replay",
      "native_assert_report_threshold_authority",
      "circles_admin_report_threshold_reader",
      "approved_products_catalog_exact",
    ]) {
      expect(APPROVED_PRODUCTS_MARKERS_SQL).toContain(marker);
    }
  });
});
