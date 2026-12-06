import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import {
  REPORT_REVIEW_THRESHOLD_BODY_SHA256,
  REPORT_REVIEW_THRESHOLD_DEFINITION_SHA256,
} from "../server/report-review-threshold-seal";
import {
  deriveReportReviewFlag,
  readCurrentOpenReportCounts,
  readCurrentReportReviewThreshold,
  validReportThreshold,
} from "../server/report-review-threshold";

// Deliberate exact G07-only mock metadata, copied from the captured actual PG17
// descriptor and authoritative Admin reader. Never a broad readiness bypass.
const capturedMetadata: Record<string, unknown>[][] = [
  [
    {
      rolcanlogin: false,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolinherit: false,
      rolreplication: false,
      rolbypassrls: false,
      schema_usage: true,
      schema_create: false,
      table_select: false,
      table_write: false,
      singleton_select: true,
      value_select: true,
      app_columns: false,
      app_table: false,
      relrowsecurity: true,
      relforcerowsecurity: true,
    },
  ],
  [
    {
      proname: "read_mobile_report_review_threshold_v1",
      args: "",
      result: "integer",
      prosecdef: true,
      provolatile: "v",
      prokind: "f",
      proconfig: ["search_path=pg_catalog, circles_admin"],
      prosrc:
        "\nDECLARE\n  v_settings jsonb;\n  v_threshold integer;\nBEGIN\n  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN\n    RETURN NULL;\n  END IF;\n  -- Fresh statement snapshot, no settings lock or inverse source-parent lock edge.\n  SELECT value INTO v_settings FROM circles_admin.settings WHERE singleton = true LIMIT 1;\n  IF NOT FOUND OR jsonb_typeof(v_settings) IS DISTINCT FROM 'object'\n     OR jsonb_typeof(v_settings -> 'reportThreshold') IS DISTINCT FROM 'number'\n     OR (v_settings ->> 'reportThreshold') !~ '^[0-9]{1,3}$' THEN\n    RETURN NULL;\n  END IF;\n  v_threshold := (v_settings ->> 'reportThreshold')::integer;\n  IF v_threshold < 1 OR v_threshold > 100 THEN\n    RETURN NULL;\n  END IF;\n  RETURN v_threshold;\nEND;\n",
      lanname: "plpgsql",
      definition:
        "CREATE OR REPLACE FUNCTION circles_admin.read_mobile_report_review_threshold_v1()\n RETURNS integer\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'pg_catalog', 'circles_admin'\nAS $function$\nDECLARE\n  v_settings jsonb;\n  v_threshold integer;\nBEGIN\n  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN\n    RETURN NULL;\n  END IF;\n  -- Fresh statement snapshot, no settings lock or inverse source-parent lock edge.\n  SELECT value INTO v_settings FROM circles_admin.settings WHERE singleton = true LIMIT 1;\n  IF NOT FOUND OR jsonb_typeof(v_settings) IS DISTINCT FROM 'object'\n     OR jsonb_typeof(v_settings -> 'reportThreshold') IS DISTINCT FROM 'number'\n     OR (v_settings ->> 'reportThreshold') !~ '^[0-9]{1,3}$' THEN\n    RETURN NULL;\n  END IF;\n  v_threshold := (v_settings ->> 'reportThreshold')::integer;\n  IF v_threshold < 1 OR v_threshold > 100 THEN\n    RETURN NULL;\n  END IF;\n  RETURN v_threshold;\nEND;\n$function$\n",
      proisstrict: false,
      proleakproof: false,
      proparallel: "u",
      proretset: false,
      pronargdefaults: 0,
      owner: "circles_admin_report_threshold_reader",
      app_execute: true,
      acl_exact: true,
    },
  ],
  [
    {
      role_name: "circles_admin_report_threshold_reader",
      member_name: "postgres",
      admin_option: true,
      inherit_option: false,
      set_option: false,
    },
  ],
  [
    {
      nspname: "circles_admin",
      proname: "read_mobile_report_review_threshold_v1",
    },
  ],
  [
    {
      nspname: "circles_admin",
      relname: "settings",
      column_name: "singleton",
      privilege_type: "SELECT",
      is_grantable: false,
    },
    {
      nspname: "circles_admin",
      relname: "settings",
      column_name: "value",
      privilege_type: "SELECT",
      is_grantable: false,
    },
  ],
  [
    {
      nspname: "circles_admin",
      privilege_type: "USAGE",
      is_grantable: false,
      owner: "postgres",
    },
  ],
  [
    {
      nspname: "circles_admin",
      relname: "settings",
      polname: "circles_admin_report_threshold_reader_select",
      polcmd: "r",
      polpermissive: true,
      expression: "(singleton = true)",
      no_check: true,
      role_exact: true,
    },
  ],
];
function exactMetadata() {
  return structuredClone(capturedMetadata);
}
const dialect = new PgDialect();
const queryText = (query: SQL) => dialect.sqlToQuery(query).sql;
function executorFor(
  metadata = exactMetadata(),
  ...options: [scalar?: unknown, raw?: boolean]
) {
  const scalar = options.length === 0 ? [{ threshold: 3 }] : options[0];
  const raw = options[1] ?? false;
  const execute = vi
    .fn<(query: SQL) => Promise<unknown>>()
    .mockResolvedValueOnce([]); // SAVEPOINT
  for (const projection of metadata) {
    execute.mockResolvedValueOnce(raw ? projection : { rows: projection });
  }
  // Drifted seals never consume the scalar; the default is also valid RELEASE.
  execute.mockResolvedValueOnce(scalar).mockResolvedValue([]);
  return execute;
}

describe("G07 independent current human-review threshold", () => {
  it.each([1, 3, 100])("accepts integer threshold %s", (value) =>
    expect(validReportThreshold(value)).toBe(true),
  );
  it.each([0, 101, 1.2, "3", null, undefined, NaN])(
    "rejects malformed threshold %s",
    (value) => expect(validReportThreshold(value)).toBe(false),
  );
  it("uses current counts and never defaults unavailable to false or legacy3", () => {
    expect(deriveReportReviewFlag("open", 5, null).reviewRequired).toBeNull();
    expect(deriveReportReviewFlag("open", null, 3).reviewRequired).toBeNull();
    expect(deriveReportReviewFlag("open", 2, 3).reviewRequired).toBe(false);
    expect(deriveReportReviewFlag("open", 3, 3).reviewRequired).toBe(true);
    expect(deriveReportReviewFlag("open", 0, 1).reviewRequired).toBe(false);
  });
  it.each(["kept", "removed"])(
    "never reopens %s despite more reports or unavailable threshold",
    (status) => {
      expect(deriveReportReviewFlag(status, 100, 1).reviewRequired).toBe(false);
      expect(deriveReportReviewFlag(status, 100, null).reviewRequired).toBe(
        false,
      );
    },
  );
  it("uses the captured actual function-body and complete-definition pins", () => {
    const f = exactMetadata()[1][0];
    expect(createHash("sha256").update(String(f.prosrc)).digest("hex")).toBe(
      REPORT_REVIEW_THRESHOLD_BODY_SHA256,
    );
    expect(
      createHash("sha256").update(String(f.definition)).digest("hex"),
    ).toBe(REPORT_REVIEW_THRESHOLD_DEFINITION_SHA256);
  });
  it("reads a fresh exact seal on each call, using raw and pg result arrays", async () => {
    const execute = executorFor();
    const next = executorFor(exactMetadata(), [{ threshold: 7 }], true);
    expect(await readCurrentReportReviewThreshold({ execute })).toBe(3);
    expect(await readCurrentReportReviewThreshold({ execute: next })).toBe(7);
    for (const mock of [execute, next]) {
      expect(mock).toHaveBeenCalledTimes(10);
      const queries = mock.mock.calls.map(([q]) => queryText(q));
      expect(queries[0]).toBe("SAVEPOINT report_review_threshold_read");
      expect(queries[8]).toContain(
        "SELECT circles_admin.read_mobile_report_review_threshold_v1()",
      );
      expect(queries[9]).toBe("RELEASE SAVEPOINT report_review_threshold_read");
      expect(queries.slice(1, 8).every((q) => /LIMIT (2|64)/.test(q))).toBe(
        true,
      );
      expect(queries.join("\n")).not.toMatch(
        /FROM circles_admin\.settings|0063|featureSettings|receipt|to_regprocedure/,
      );
    }
  });
  it("missing optional reader does not invoke the scalar", async () => {
    const metadata = exactMetadata();
    metadata[1] = [];
    const execute = executorFor(metadata);
    expect(await readCurrentReportReviewThreshold({ execute })).toBeNull();
    expect(execute).toHaveBeenCalledTimes(9);
    expect(queryText(execute.mock.calls[8][0])).toBe(
      "RELEASE SAVEPOINT report_review_threshold_read",
    );
  });
  it.each([
    ["body", 1, "prosrc", "\nBEGIN RETURN 7; END;\n"],
    [
      "definition",
      1,
      "definition",
      "CREATE OR REPLACE FUNCTION drifted() RETURNS integer AS 'SELECT 7' LANGUAGE sql",
    ],
    ["owner", 1, "owner", "postgres"],
    ["ACL", 1, "acl_exact", false],
    ["app execute", 1, "app_execute", false],
    ["config", 1, "proconfig", ["search_path=public"]],
    [
      "extra config",
      1,
      "proconfig",
      ["search_path=pg_catalog, circles_admin", "work_mem=64MB"],
    ],
    ["signature", 1, "args", "v integer"],
    ["result", 1, "result", "bigint"],
    ["definer", 1, "prosecdef", false],
    ["volatility", 1, "provolatile", "s"],
    ["kind", 1, "prokind", "p"],
    ["language", 1, "lanname", "sql"],
    ["strict", 1, "proisstrict", true],
    ["leakproof", 1, "proleakproof", true],
    ["parallel", 1, "proparallel", "s"],
    ["retset", 1, "proretset", true],
    ["default arguments", 1, "pronargdefaults", 1],
    ["reader login", 0, "rolcanlogin", true],
    ["reader superuser", 0, "rolsuper", true],
    ["reader bypass RLS", 0, "rolbypassrls", true],
    ["reader table grant", 0, "table_select", true],
    ["app column grant", 0, "app_columns", true],
    ["forced RLS", 0, "relforcerowsecurity", false],
    ["installer membership SET", 2, "set_option", true],
    ["owned function", 3, "proname", "other"],
    ["column grant option", 4, "is_grantable", true],
    ["column privilege", 4, "privilege_type", "UPDATE"],
    ["schema grant", 5, "privilege_type", "CREATE"],
    ["schema owner", 5, "owner", "other"],
    ["policy expression", 6, "expression", "true"],
    ["policy roles", 6, "role_exact", false],
    ["policy check", 6, "no_check", false],
  ] as const)(
    "refuses %s drift even if the scalar would return valid 7",
    async (_name, index, field, value) => {
      const metadata = exactMetadata();
      metadata[index][0][field] = value;
      const execute = executorFor(metadata, [{ threshold: 7 }]);
      expect(await readCurrentReportReviewThreshold({ execute })).toBeNull();
      expect(execute).toHaveBeenCalledTimes(9);
      expect(queryText(execute.mock.calls[8][0])).toBe(
        "RELEASE SAVEPOINT report_review_threshold_read",
      );
    },
  );
  it.each([0, 1, 2, 3, 4, 5, 6])(
    "refuses extra/overloaded metadata rows in projection %s",
    async (index) => {
      const metadata = exactMetadata();
      metadata[index].push({ ...metadata[index][0] });
      const execute = executorFor(metadata);
      expect(await readCurrentReportReviewThreshold({ execute })).toBeNull();
      expect(execute).toHaveBeenCalledTimes(9);
    },
  );
  it.each([
    {},
    null,
    undefined,
    { rows: null },
    { rows: {} },
    { rows: "invalid" },
  ])("recovers unsupported optional metadata envelope %j", async (envelope) => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(envelope)
      .mockResolvedValue([]);
    expect(await readCurrentReportReviewThreshold({ execute })).toBeNull();
    expect(execute).toHaveBeenCalledTimes(4);
    expect(queryText(execute.mock.calls[2][0])).toBe(
      "ROLLBACK TO SAVEPOINT report_review_threshold_read",
    );
  });
  it.each([
    {},
    null,
    undefined,
    { rows: null },
    { rows: {} },
    { rows: "invalid" },
  ])("recovers unsupported optional scalar envelope %j", async (envelope) => {
    const execute = executorFor(exactMetadata(), envelope);
    expect(await readCurrentReportReviewThreshold({ execute })).toBeNull();
    expect(execute).toHaveBeenCalledTimes(11);
    expect(queryText(execute.mock.calls[9][0])).toBe(
      "ROLLBACK TO SAVEPOINT report_review_threshold_read",
    );
  });
  it.each([
    { scalar: [] },
    { scalar: [null] },
    { scalar: [{}] },
    { scalar: [{ threshold: "3" }] },
    { scalar: [{ threshold: 0 }] },
    { scalar: [{ threshold: 101 }] },
    { scalar: [{ threshold: 3 }, { threshold: 7 }] },
  ])(
    "leaves malformed or absent scalar projection %j unavailable",
    async ({ scalar }) => {
      const execute = executorFor(exactMetadata(), scalar);
      expect(await readCurrentReportReviewThreshold({ execute })).toBeNull();
    },
  );
  it("recovers statement errors using the owned savepoint and reports null", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("permission denied"))
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    expect(await readCurrentReportReviewThreshold({ execute })).toBeNull();
    expect(execute).toHaveBeenCalledTimes(4);
  });
  it("does not hide transaction recovery failure", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("read error"))
      .mockRejectedValueOnce(new Error("recovery failed"));
    await expect(readCurrentReportReviewThreshold({ execute })).rejects.toThrow(
      "recovery failed",
    );
  });
  it("does not hide RELEASE recovery failure", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("read error"))
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("release failed"));
    await expect(readCurrentReportReviewThreshold({ execute })).rejects.toThrow(
      "release failed",
    );
  });
  it.each([
    {},
    null,
    undefined,
    { rows: null },
    { rows: {} },
    { rows: "invalid" },
  ])("throws on unsupported grouped count envelope %j", async (envelope) => {
    const execute = vi.fn().mockResolvedValue(envelope);
    await expect(
      readCurrentOpenReportCounts({ execute }, [
        { sourcePostId: 1, status: "open" },
      ]),
    ).rejects.toThrow("Unsupported");
  });
  it.each([{ envelope: [] }, { envelope: { rows: [] } }])(
    "certifies genuinely successful empty count envelope %j as zero",
    async ({ envelope }) => {
      const execute = vi.fn().mockResolvedValue(envelope);
      expect(
        await readCurrentOpenReportCounts({ execute }, [
          { sourcePostId: 1, status: "open" },
        ]),
      ).toEqual(new Map([[1, 0]]));
    },
  );
  it("returns no count query for final cases, bounds pages and derives real zero", async () => {
    const execute = vi
      .fn()
      .mockResolvedValue({ rows: [{ postId: 1, count: 2 }] });
    expect(
      (
        await readCurrentOpenReportCounts({ execute }, [
          { sourcePostId: 1, status: "kept" },
        ])
      ).size,
    ).toBe(0);
    expect(execute).not.toHaveBeenCalled();
    expect(
      await readCurrentOpenReportCounts({ execute }, [
        { sourcePostId: 1, status: "open" },
        { sourcePostId: 2, status: "open" },
      ]),
    ).toEqual(
      new Map([
        [1, 2],
        [2, 0],
      ]),
    );
    await expect(
      readCurrentOpenReportCounts(
        { execute },
        Array.from({ length: 51 }, () => ({ sourcePostId: 1, status: "open" })),
      ),
    ).rejects.toThrow("unbounded");
  });
  it("rejects duplicate or malformed grouped results rather than certifying zeros", async () => {
    const execute = vi
      .fn()
      .mockResolvedValue({ rows: [{ postId: 1, count: "3" }] });
    await expect(
      readCurrentOpenReportCounts({ execute }, [
        { sourcePostId: 1, status: "open" },
      ]),
    ).rejects.toThrow("Malformed");
  });
});
