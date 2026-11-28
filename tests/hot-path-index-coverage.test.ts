import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Pins the indexes two hot paths depend on. Both were sequential scans on tables
 * that grow without bound, and both sit on request paths that hold locks.
 *
 * The check reads the declared DDL rather than a live database: the migration
 * artifact is what a reviewed apply_migration executes.
 */

const baseline = readFileSync("drizzle/postgres/0000_circles_app.sql", "utf8");
const perfIndexes = readFileSync("drizzle/postgres/0001_perf_indexes.sql", "utf8");
const allDdl = `${baseline}\n${perfIndexes}`;

function indexColumns(indexName: string): string[] | null {
  const match = allDdl.match(
    new RegExp(`CREATE INDEX(?: IF NOT EXISTS)? ${indexName}\\s+ON [^(]+\\(([^)]*)\\)`),
  );
  if (!match) return null;
  return match[1]!
    .split(",")
    .map((column) => column.trim().replace(/^"|"$/g, ""));
}

describe("hot path index coverage", () => {
  it("indexes the per-viewer liveSignals poll by its leading predicates", () => {
    const columns = indexColumns("live_signals_stream_to_id_idx");
    expect(columns).toEqual(["streamId", "toId", "toGeneration", "id"]);
  });

  it("indexes liveSignals teardown and TTL sweeps by stream", () => {
    expect(indexColumns("live_signals_stream_created_idx")).toEqual([
      "streamId",
      "createdAt",
    ]);
  });

  it("leads the messages rate-limit index on authorId", () => {
    const columns = indexColumns("messages_author_created_idx");
    expect(columns).toEqual(["authorId", "createdAt"]);
    // The limiter filters on authorId and a createdAt window, so the author must
    // be the leading column; a createdAt-leading index would not serve it.
    expect(columns?.[0]).toBe("authorId");
  });

  it("keeps the indexes declared in the drizzle schema in step with the DDL", () => {
    const liveSchema = readFileSync("drizzle/live-schema.ts", "utf8");
    const mainSchema = readFileSync("drizzle/schema.ts", "utf8");

    expect(liveSchema).toContain('index("live_signals_stream_to_id_idx")');
    expect(liveSchema).toContain('index("live_signals_stream_created_idx")');
    expect(mainSchema).toContain('index("messages_author_created_idx")');
  });

  it("is idempotent so a re-apply cannot fail on an existing index", () => {
    const creates = perfIndexes.match(/CREATE INDEX[^\n]*/g) ?? [];
    expect(creates.length).toBe(3);
    for (const statement of creates) {
      expect(statement).toContain("IF NOT EXISTS");
    }
  });
});
