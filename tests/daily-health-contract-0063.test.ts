import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as activitySchema from "../drizzle/activity-schema";
import * as graduationSchema from "../drizzle/graduation-schema";
import * as liveSchema from "../drizzle/live-schema";
import * as moderationSchema from "../drizzle/moderation-schema";
import * as coreSchema from "../drizzle/schema";
import * as safetySchema from "../drizzle/safety-schema";
import * as sessionSchema from "../drizzle/session-schema";
import { REQUIRED_APPLICATION_COLUMNS } from "../scripts/recover-api.mjs";

// Static checks only. They read SQL and TypeScript sources and never open a database.
const migrationsDir = path.resolve(
  import.meta.dirname,
  "../operations/migrations",
);
const read = (name: string) =>
  readFileSync(path.join(migrationsDir, name), "utf8");
const refresh = read("0063_circles_ops_health_contract_refresh.sql");
const required = REQUIRED_APPLICATION_COLUMNS as Record<
  string,
  readonly string[]
>;

function names(text: string): string[] {
  return [...text.matchAll(/'([^']+)'::pg_catalog\.name/g)].map((m) => m[1]);
}

function anchorPair(label: string): { before: string; after: string } {
  const pattern = new RegExp(
    `-- ${label}\\n  v_old_(\\d+) constant text := \\$anchor\\$([\\s\\S]*?)\\$anchor\\$;\\n  v_new_\\1 constant text := \\$anchor\\$([\\s\\S]*?)\\$anchor\\$;`,
  );
  const match = refresh.match(pattern);
  if (!match) throw new Error(`missing anchor ${label}`);
  return { before: match[2], after: match[3] };
}

function shapeRows(text: string): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  for (const match of text.matchAll(
    /\('([^']+)'::pg_catalog\.name, ARRAY\[([^\]]*)\]\s?\)/g,
  )) {
    rows.set(match[1], names(match[2]));
  }
  return rows;
}

function arrayDeclaration(text: string, variable: string): string[] {
  const match = text.match(
    new RegExp(
      `${variable} pg_catalog\\.name\\[\\] := ARRAY\\[([\\s\\S]*?)\\];`,
    ),
  );
  if (!match) throw new Error(`missing ${variable}`);
  return names(match[1]);
}

// The installed core contract: 0013's 27 tables, with 0027's inbox columns.
const baseline = read("0013_circles_ops_moderation_health.sql");
const coreTables = arrayDeclaration(baseline, "v_expected_tables");
const coreIdentity = arrayDeclaration(baseline, "v_identity_tables");
const coreShape = shapeRows(
  baseline.slice(
    baseline.indexOf("WITH expected_shape"),
    baseline.indexOf("), observed_shape AS ("),
  ),
);
for (const table of ["conversations", "messages"]) {
  coreShape.set(table, [...(coreShape.get(table) ?? []), "inboxCreatedXid"]);
}

const declarations = anchorPair("identity_and_extension_declarations").after;
const extensionTables = arrayDeclaration(declarations, "v_extension_tables");
// The anchor ends 0013's identity list at moderationActions; the new names follow it.
const [lastCoreIdentity, ...extensionIdentity] = names(
  declarations.split("];")[0],
);

const finalShape = new Map(coreShape);
for (const table of ["circles", "posts", "socialUploads"]) {
  for (const [name, columns] of shapeRows(
    anchorPair(`${table}_space_column`).after,
  )) {
    finalShape.set(name, columns);
  }
}
for (const [name, columns] of shapeRows(
  anchorPair("extension_shape_rows").after,
)) {
  finalShape.set(name, columns);
}

type DrizzleTable = {
  name: string;
  columns: { name: string; identity: boolean }[];
};
const drizzleTables: DrizzleTable[] = [
  coreSchema,
  liveSchema,
  graduationSchema,
  sessionSchema,
  activitySchema,
  moderationSchema,
  safetySchema,
].flatMap((module) =>
  Object.values(module).flatMap((candidate) => {
    if (!(candidate instanceof PgTable)) return [];
    const config = getTableConfig(candidate);
    return [
      {
        name: config.name,
        columns: config.columns.map((column) => ({
          name: column.name,
          identity: Boolean(
            (column as unknown as { generatedIdentity?: unknown })
              .generatedIdentity,
          ),
        })),
      },
    ];
  }),
);

describe("0063 daily health contract refresh", () => {
  it("is marked applied, owner-gated and refuses an unreviewed body", () => {
    expect(refresh.split("\n")[0]).toMatch(/^-- APPLIED live on 3 Dec 2026/);
    expect(refresh).toContain(
      "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';",
    );
    expect(refresh).toContain("session_user <> 'postgres'");
    expect(refresh).toMatch(
      /v_expected_before_md5 constant text := '[0-9a-f]{32}';/,
    );
    expect(refresh).toMatch(
      /v_expected_after_md5 constant text := '[0-9a-f]{32}';/,
    );
    expect(refresh).not.toMatch(
      /\b(INSERT INTO|UPDATE|DELETE FROM) circles_app\b/,
    );
  });

  it("checks every anchor it replaces for a single occurrence", () => {
    const pairs = [...refresh.matchAll(/v_old_(\d+) constant text/g)].map(
      (m) => m[1],
    );
    expect(pairs.length).toBeGreaterThanOrEqual(7);
    for (const index of pairs) {
      expect(refresh).toContain(
        `pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_${index})) <> 2`,
      );
      expect(refresh).toContain(`v_old_${index}, v_new_${index})`);
    }
  });

  it("covers exactly the 49 application tables, with no overlap", () => {
    expect(coreTables).toHaveLength(27);
    expect(extensionTables).toHaveLength(22);
    expect(coreTables.filter((t) => extensionTables.includes(t))).toEqual([]);
    expect([...coreTables, ...extensionTables].sort()).toEqual(
      Object.keys(required).sort(),
    );
    expect([...finalShape.keys()].sort()).toEqual(Object.keys(required).sort());
  });

  it("expects the same ordered columns as the recovery contract and Drizzle", () => {
    // The health job compares physical column order. 0045 added contentTakedowns.source with
    // ALTER TABLE, so it sits last in the database while the sources list it before takenDownBy.
    const appendedLater: Record<string, string[]> = {
      contentTakedowns: ["source"],
    };
    const physicalOrder = (table: string, columns: readonly string[]) => {
      const appended = appendedLater[table] ?? [];
      return [...columns.filter((c) => !appended.includes(c)), ...appended];
    };
    for (const [table, columns] of finalShape) {
      expect(columns, table).toEqual(physicalOrder(table, required[table]));
    }
    for (const table of drizzleTables) {
      expect(finalShape.get(table.name), table.name).toEqual(
        physicalOrder(
          table.name,
          table.columns.map((column) => column.name),
        ),
      );
    }
  });

  it("expects one identity sequence for each Drizzle identity id column", () => {
    const drizzleIdentity = drizzleTables
      .filter((table) =>
        table.columns.some((c) => c.name === "id" && c.identity),
      )
      .map((table) => table.name)
      .sort();
    expect(lastCoreIdentity).toBe(coreIdentity.at(-1));
    const expected = [...coreIdentity, ...extensionIdentity];
    expect(new Set(expected).size).toBe(expected.length);
    expect(expected).toHaveLength(36);
    expect([...expected].sort()).toEqual(drizzleIdentity);
  });

  it("matches the runtime grants written in the migrations for the new tables", () => {
    const grants = new Map<string, Set<string>>();
    const files = readdirSync(migrationsDir)
      .filter((name) => name.endsWith(".sql") && name < "0063")
      .sort();
    const statement =
      /\b(GRANT|REVOKE)\s+([A-Z, ]+?)\s+ON\s+(?:TABLE\s+)?circles_app\."?(\w+)"?\s+(?:TO|FROM)\s+([\w, ]+);/g;
    for (const file of files) {
      const text = read(file)
        .split("\n")
        .map((line) => line.replace(/--.*$/, ""))
        .join("\n");
      for (const [, verb, list, table, roles] of text.matchAll(statement)) {
        if (
          !roles
            .split(",")
            .some((role) => role.trim() === "circles_app_runtime")
        )
          continue;
        const set = grants.get(table) ?? new Set<string>();
        const privileges =
          list.trim() === "ALL"
            ? [
                "SELECT",
                "INSERT",
                "UPDATE",
                "DELETE",
                "TRUNCATE",
                "REFERENCES",
                "TRIGGER",
              ]
            : list.split(",").map((privilege) => privilege.trim());
        for (const privilege of privileges) {
          if (verb === "GRANT") set.add(privilege);
          else set.delete(privilege);
        }
        grants.set(table, set);
      }
    }
    const block = anchorPair("extension_grants").after;
    const rows = [
      ...block.matchAll(
        /\('([^']+)'::pg_catalog\.name, (true|false), (true|false), (true|false), (true|false)\)/g,
      ),
    ];
    expect(rows.map((row) => row[1]).sort()).toEqual(
      [...extensionTables].sort(),
    );
    for (const [, table, s, i, u, d] of rows) {
      const written = grants.get(table);
      expect(written, table).toBeDefined();
      expect(
        {
          SELECT: s === "true",
          INSERT: i === "true",
          UPDATE: u === "true",
          DELETE: d === "true",
        },
        table,
      ).toEqual({
        SELECT: written!.has("SELECT"),
        INSERT: written!.has("INSERT"),
        UPDATE: written!.has("UPDATE"),
        DELETE: written!.has("DELETE"),
      });
    }
  });
});
