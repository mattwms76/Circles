import { afterEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { PgDialect } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import {
  removedContentHoldReady,
  REMOVED_CONTENT_HOLD_SCHEMA_MESSAGE,
} from "../server/removed-content-hold";
import {
  APPROVED_PRODUCTS_MARKERS_SQL,
  APPROVED_PRODUCTS_READINESS_SQL,
} from "../server/_core/approved-products-operations-contract";

// Real Drizzle transaction interface, synthetic execute results only. The pool
// cannot target a live database; no query/connect is used in this unit boundary.
const pools: Pool[] = [];
function fixture() {
  const pool = new Pool({
    host: "/nonexistent/approved-product-hold-unit",
    user: "synthetic_fixture",
    database: "synthetic_fixture",
    connectionTimeoutMillis: 20,
  });
  pools.push(pool);
  const query = vi.spyOn(pool, "query");
  const db = drizzle(pool);
  const execute = vi.spyOn(db, "execute");
  execute.mockRejectedValue(new Error("Unexpected synthetic catalog query"));
  const dialect = new PgDialect();
  return {
    db,
    execute,
    query,
    rows(rows: Record<string, unknown>[]) {
      execute.mockResolvedValueOnce({
        rows,
        rowCount: rows.length,
        command: "SELECT",
        oid: 0,
        fields: [],
      });
    },
    statements() {
      return execute.mock.calls.map(([statement]) =>
        typeof statement === "string"
          ? statement
          : dialect.sqlToQuery(statement.getSQL()).sql,
      );
    },
  };
}
afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
  vi.restoreAllMocks();
});

describe("approved-product hold admission (synthetic catalog execute seam)", () => {
  it("uses the complete fresh successor through the same transaction interface", async () => {
    const f = fixture();
    f.rows([{ required: true }]);
    f.rows([{ ready: true }]);
    await expect(removedContentHoldReady(f.db)).resolves.toBe(true);
    expect(f.statements()).toEqual([
      APPROVED_PRODUCTS_MARKERS_SQL,
      APPROVED_PRODUCTS_READINESS_SQL,
    ]);
    expect(f.query).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "true", 1, false])(
    "rejects unavailable successor readiness %s without legacy fallback",
    async (ready) => {
      const f = fixture();
      f.rows([{ required: true }]);
      f.rows(ready === undefined ? [] : [{ ready }]);
      await expect(removedContentHoldReady(f.db)).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
        message: REMOVED_CONTENT_HOLD_SCHEMA_MESSAGE,
      });
      expect(f.statements()).toEqual([
        APPROVED_PRODUCTS_MARKERS_SQL,
        APPROVED_PRODUCTS_READINESS_SQL,
      ]);
      expect(f.query).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, null, "true", "false", 0, 1])(
    "rejects missing/malformed product marker %s before any predecessor lookup",
    async (required) => {
      const f = fixture();
      f.rows(required === undefined ? [] : [{ required }]);
      await expect(removedContentHoldReady(f.db)).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
        message: REMOVED_CONTENT_HOLD_SCHEMA_MESSAGE,
      });
      expect(f.statements()).toEqual([APPROVED_PRODUCTS_MARKERS_SQL]);
      expect(f.query).not.toHaveBeenCalled();
    },
  );

  it("keeps only explicit no-product/no-hold absence as false", async () => {
    const f = fixture();
    f.rows([{ required: false }]);
    f.rows([{ markers: 0, residue: false }]);
    await expect(removedContentHoldReady(f.db)).resolves.toBe(false);
    expect(f.statements()).toHaveLength(2);
    expect(f.statements()[0]).toBe(APPROVED_PRODUCTS_MARKERS_SQL);
    expect(f.statements()[1]).toContain("as markers");
    expect(f.query).not.toHaveBeenCalled();
  });

  it("keeps the original exact hold catalog on explicit product absence", async () => {
    const f = fixture();
    f.rows([{ required: false }]);
    f.rows([{ markers: 2, residue: true }]);
    f.rows([{ ready: true }]);
    await expect(removedContentHoldReady(f.db)).resolves.toBe(true);
    expect(f.statements()).toHaveLength(3);
    expect(f.statements()[2]).toContain("WITH expected AS");
    expect(f.statements()[2]).not.toBe(APPROVED_PRODUCTS_READINESS_SQL);
    expect(f.query).not.toHaveBeenCalled();
  });

  it.each([0, 1, undefined])(
    "keeps partial legacy hold marker %s unavailable, not false",
    async (markers) => {
      const f = fixture();
      f.rows([{ required: false }]);
      f.rows([{ markers, residue: true }]);
      f.rows([{ ready: true }]);
      await expect(removedContentHoldReady(f.db)).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      });
      expect(f.execute).toHaveBeenCalledTimes(3);
      expect(f.query).not.toHaveBeenCalled();
    },
  );

  it("does not cache a success after the next fresh marker becomes unavailable", async () => {
    const f = fixture();
    f.rows([{ required: true }]);
    f.rows([{ ready: true }]);
    f.rows([{ required: true }]);
    f.rows([{ ready: false }]);
    await expect(removedContentHoldReady(f.db)).resolves.toBe(true);
    await expect(removedContentHoldReady(f.db)).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
    });
    expect(f.execute).toHaveBeenCalledTimes(4);
    expect(f.query).not.toHaveBeenCalled();
  });
});
