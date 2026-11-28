import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEGACY_TABLES } from "../scripts/supabase-data-manifest.mjs";

/**
 * The Supabase copy is a one-time MySQL -> Postgres transfer of the pre-cutover
 * dataset, so the manifest must match the legacy MySQL migrations exactly. A
 * table that exists in the legacy schema but not the manifest would be skipped by
 * the copy and invisible to the parity check; a table in the manifest that the
 * legacy schema never created would fail the source preflight.
 */

function legacyMySqlTables(): string[] {
  const names = new Set<string>();
  for (const file of readdirSync("drizzle")) {
    if (!/^000\d.*\.sql$/.test(file)) continue;
    const sql = readFileSync(`drizzle/${file}`, "utf8");
    for (const match of sql.matchAll(/CREATE TABLE\s+`([A-Za-z_]+)`/g)) {
      names.add(match[1]);
    }
  }
  return [...names].sort();
}

describe("legacy migration manifest", () => {
  it("lists exactly the tables the legacy MySQL migrations created", () => {
    const manifest = LEGACY_TABLES.map((table) => table.name).sort();
    expect(manifest).toEqual(legacyMySqlTables());
  });

  it("does not claim tables that only exist after the Postgres cutover", () => {
    const manifest = new Set(LEGACY_TABLES.map((table) => table.name));
    // These were introduced in the Postgres schema, never in the MySQL source.
    for (const name of ["safetyReports", "moderationCases", "stories"]) {
      expect(manifest.has(name)).toBe(false);
    }
  });

  it("migrates every column the legacy messages table actually had", () => {
    const sql = readFileSync("drizzle/0001_foamy_jean_grey.sql", "utf8");
    const block = sql.slice(sql.indexOf("CREATE TABLE `messages`"));
    const body = block.slice(0, block.indexOf(");"));
    const columns = [...body.matchAll(/^\s*`([A-Za-z_]+)`/gm)].map(
      (match) => match[1],
    );

    const messages = LEGACY_TABLES.find((table) => table.name === "messages");
    expect(messages?.columns).toEqual(columns);
  });
});
