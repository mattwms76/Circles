import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const MIGRATION = "operations/migrations/0057_circles_hot_path_indexes.sql";

/** [index name, table, indexed columns as pg_get_indexdef prints them]. */
const INDEXES: [string, string, string][] = [
  [
    "live_signals_stream_to_id_idx",
    "liveSignals",
    '("streamId", "toId", "toGeneration", id)',
  ],
  [
    "live_signals_stream_created_idx",
    "liveSignals",
    '("streamId", "createdAt")',
  ],
  ["messages_author_created_idx", "messages", '("authorId", "createdAt")'],
];

describe("0057 hot-path indexes (source)", () => {
  const source = readFileSync(MIGRATION, "utf8");

  it("is owner-gated, additive and transactional", () => {
    expect(source).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(source).toContain("BEGIN;");
    expect(source).toContain("COMMIT;");
    const statements = source.replace(/^--.*$/gm, "");
    expect(statements).not.toMatch(
      /\b(DROP|REVOKE|ALTER|DELETE|TRUNCATE|GRANT|UNIQUE)\b/i,
    );
  });
});

describe.skipIf(!hasSafetyPostgres)(
  "0057 hot-path indexes against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
    });

    afterAll(async () => {
      await fixture?.stop();
    });

    it("installs each index on the intended columns", async () => {
      const { rows } = await fixture.pool.query<{
        index_name: string;
        table_name: string;
        definition: string;
      }>(
        `select i.relname as index_name, t.relname as table_name,
                pg_catalog.pg_get_indexdef(i.oid) as definition
           from pg_catalog.pg_index x
           join pg_catalog.pg_class i on i.oid = x.indexrelid
           join pg_catalog.pg_class t on t.oid = x.indrelid
           join pg_catalog.pg_namespace n on n.oid = t.relnamespace
          where n.nspname = 'circles_app' and i.relname = any($1::text[])`,
        [INDEXES.map(([name]) => name)],
      );
      expect(rows).toHaveLength(INDEXES.length);
      for (const [name, table, columns] of INDEXES) {
        const row = rows.find((candidate) => candidate.index_name === name);
        expect(row?.table_name).toBe(table);
        expect(row?.definition).toContain(`USING btree ${columns}`);
      }
    });

    it("is safe to apply again", async () => {
      await fixture.pool.query(
        "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n" +
          readFileSync(MIGRATION, "utf8"),
      );
      const { rows } = await fixture.pool.query<{ count: string }>(
        `select count(*)::text as count from pg_catalog.pg_indexes
          where schemaname = 'circles_app' and indexname = any($1::text[])`,
        [INDEXES.map(([name]) => name)],
      );
      expect(rows[0]?.count).toBe(String(INDEXES.length));
    });
  },
);
