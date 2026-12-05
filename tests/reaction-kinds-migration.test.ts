import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
  SAFETY_BASELINE_MIGRATIONS,
} from "./helpers/safety-pg-fixture";

/**
 * 0048 was the one migration that could not be exercised earlier: ALTER TYPE ... ADD VALUE cannot
 * run inside a transaction block, so it must be applied statement by statement. This proves it
 * against a real PostgreSQL, and proves it is re-runnable.
 */
const root = path.resolve(import.meta.dirname, "..");
const MIGRATION = "operations/migrations/0048_circles_reaction_kinds.sql";

/** Splits on statement boundaries, keeping dollar-quoted DO blocks intact. */
function statements(sql: string): string[] {
  const out: string[] = [];
  let buffer = "";
  let dollarTag: string | null = null;
  for (const line of sql.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("--") && !dollarTag) continue;
    const tagMatch = trimmed.match(/\$([a-z_]*)\$/i);
    if (tagMatch) {
      if (!dollarTag) dollarTag = tagMatch[0];
      else if (tagMatch[0] === dollarTag) dollarTag = null;
    }
    buffer += `${line}\n`;
    if (!dollarTag && trimmed.endsWith(";")) {
      out.push(buffer.trim());
      buffer = "";
    }
  }
  if (buffer.trim()) out.push(buffer.trim());
  return out;
}

describe.skipIf(!hasSafetyPostgres)(
  "reaction kinds migration (real PostgreSQL)",
  () => {
    let stop: (() => Promise<void>) | null = null;
    let query: ((sql: string) => Promise<{ rows: unknown[] }>) | null = null;

    beforeAll(async () => {
      const fixture = await startSafetyPostgres(
        SAFETY_BASELINE_MIGRATIONS.filter((file) => file !== MIGRATION),
      );
      stop = fixture.stop;
      query = (sql: string) => fixture.pool.query(sql);
    }, 120_000);
    afterAll(async () => {
      await stop?.();
    }, 30_000);

    const apply = async () => {
      // Approval is session scoped, and every statement shares this connection pool entry only
      // by luck, so the guard is satisfied by setting it immediately before each statement.
      for (const statement of statements(
        readFileSync(path.join(root, MIGRATION), "utf8"),
      )) {
        await query!(
          "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
        );
        await query!(statement);
      }
    };

    it("adds love, celebrate and support to the reaction enum", async () => {
      const before = await query!(
        "select pg_catalog.enum_range(null::circles_app.reaction_type) as kinds",
      );
      expect(before.rows[0]).toEqual({ kinds: "{like}" });

      await apply();

      const after = await query!(
        "select pg_catalog.enum_range(null::circles_app.reaction_type) as kinds",
      );
      expect(after.rows[0]).toEqual({
        kinds: "{like,love,celebrate,support}",
      });
    });

    it("is re-runnable without error", async () => {
      await apply();
      const after = await query!(
        "select pg_catalog.enum_range(null::circles_app.reaction_type) as kinds",
      );
      expect(after.rows[0]).toEqual({ kinds: "{like,love,celebrate,support}" });
    });
  },
);
