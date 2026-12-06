import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { circles, users } from "../drizzle/schema";

const migration = readFileSync(
  fileURLToPath(
    new URL(
      "../operations/migrations/0062_circles_approved_product_fields.sql",
      import.meta.url,
    ),
  ),
  "utf8",
);

// Query-builder evidence only. Actual ACL/SQL/default proof lives in the separate
// finite approved-product-schema PostgreSQL rehearsal, never a mocked readiness row.
describe("approved-product-schema", () => {
  it("maps an operator badge, not an auth or KYC field", () => {
    expect(users.operatorVerified.name).toBe("operatorVerified");
    expect(users.operatorVerified.dataType).toBe("boolean");
    expect(users.operatorVerified.notNull).toBe(true);
    expect(users.operatorVerified.default).toBe(false);
    expect(getTableConfig(users).schema).toBe("circles_app");
    expect(users.role.enumValues).toEqual(["user", "admin"]);
  });

  it("maps a circle pause without changing privacy or owner semantics", () => {
    expect(circles.paused.name).toBe("paused");
    expect(circles.paused.dataType).toBe("boolean");
    expect(circles.paused.notNull).toBe(true);
    expect(circles.paused.default).toBe(false);
    expect(getTableConfig(circles).schema).toBe("circles_app");
    expect(circles.privacy.enumValues).toEqual(["public", "private"]);
  });

  it("uses owner approval, bounded statements and the existing policy lock", () => {
    expect(migration).toContain("session_user <> 'postgres'");
    expect(migration).toContain("current_user <> 'postgres'");
    expect(migration).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(migration).toContain("lock_timeout='2s'");
    expect(migration).toContain("statement_timeout='30s'");
    expect(migration).toContain("'circles.dbpolicy.v1'");
  });

  it("refuses partial, old-column and new-field drift rather than repairing", () => {
    expect(migration).toContain("installed NOT IN (0,2)");
    expect(migration).toContain("actual IS DISTINCT FROM expected->table_name");
    expect(migration).toContain("refuse product-column drift");
    expect(migration).toContain("relrowsecurity AND relforcerowsecurity");
    expect(migration).not.toMatch(/ADD COLUMN IF NOT EXISTS/i);
    expect(migration).not.toMatch(/DROP (?:TABLE|COLUMN|POLICY)/i);
    expect(migration).not.toMatch(/CREATE (?:POLICY|FUNCTION)/i);
  });

  it("narrows only runtime table writes and checks effective inherited rights", () => {
    expect(migration).toContain(
      "REVOKE INSERT,UPDATE ON TABLE circles_app.%I FROM circles_app_runtime",
    );
    expect(migration).toContain("GRANT INSERT (%s)");
    expect(migration).toContain("GRANT UPDATE (%s)");
    expect(migration).toContain("a.attname<>field_name");
    expect(migration).toContain(
      "refuse effective runtime product write privileges",
    );
    expect(migration).not.toMatch(/GRANT .* TO (?:PUBLIC|anon|authenticated)/i);
    expect(migration.replace(/^--.*$/gm, "")).not.toMatch(
      /(?:GRANT|REVOKE).*CASCADE/i,
    );
  });

  it("exposes why runtime user inserts must omit the protected default column", () => {
    const query = drizzle
      .mock()
      .insert(users)
      .values({ openId: "synthetic" })
      .toSQL();
    expect(query.sql).toContain('"operatorVerified"');
    expect(query.sql).toContain("default");
    expect(query.params).toEqual(["synthetic"]);
  });

  it("exposes why runtime circle inserts must omit the protected default column", () => {
    const query = drizzle
      .mock()
      .insert(circles)
      .values({
        ownerId: 1,
        name: "Synthetic",
        description: "",
        category: "art",
      })
      .toSQL();
    expect(query.sql).toContain('"paused"');
    expect(query.sql).toContain("default");
    expect(query.params).toEqual([1, "Synthetic", "", "art"]);
  });
});
