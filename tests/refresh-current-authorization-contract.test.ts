import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const { refreshContract } = await import(
  new URL(
    "../scripts/refresh-current-authorization-contract.mjs",
    import.meta.url,
  ).href
);

const fixture = JSON.parse(
  readFileSync("scripts/fixtures/current-authorization-contract.json", "utf8"),
);

function reportFrom(contract: typeof fixture) {
  const admin = contract.policies.filter(
    (row: { schema_name: string }) => row.schema_name === "circles_admin",
  );
  return {
    audit_name: "circles-supabase-security-audit",
    executed_at_utc: contract.captured_at_utc,
    evidence: {
      // The live app query returns both schemas, with keys in catalog order.
      policies: [...contract.policies]
        .reverse()
        .map((row: Record<string, unknown>) =>
          Object.fromEntries(Object.entries(row).reverse()),
        ),
      admin_policies: admin,
      admin_functions: contract.admin_functions.map(
        (row: Record<string, unknown>) => ({
          ...row,
          routine_name: "ignored",
          has_explicit_search_path: true,
        }),
      ),
    },
  };
}

describe("refresh-current-authorization-contract", () => {
  it("reproduces the committed fixture from matching audit evidence", () => {
    expect(
      refreshContract(fixture, reportFrom(fixture), fixture.captured_at_utc),
    ).toEqual(fixture);
  });

  it("keeps the admin table and ACL sections untouched", () => {
    const report = reportFrom(fixture);
    report.evidence.admin_functions.pop();
    const refreshed = refreshContract(fixture, report, "2030-01-01T00:00:00Z");
    expect(refreshed.admin_functions).toHaveLength(
      fixture.admin_functions.length - 1,
    );
    for (const key of [
      "admin_tables",
      "admin_schema_acl",
      "admin_table_acl",
      "admin_column_acl",
    ])
      expect(refreshed[key]).toEqual(fixture[key]);
    expect(refreshed.source_schema_sha256).not.toBe(
      fixture.source_schema_sha256,
    );
  });

  it("rejects a report without policy or admin-function evidence", () => {
    expect(() =>
      refreshContract(fixture, { audit_name: "x", evidence: {} }, "now"),
    ).toThrow();
  });
});
