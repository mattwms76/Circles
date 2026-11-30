import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

/**
 * Proves the pending migration chain applies cleanly, in order, to a real PostgreSQL 17.
 *
 * 0047 -> 0050 are the migrations an owner still has to apply. They were each reviewed in
 * isolation; this exercises them together on the same database the way they will actually run,
 * including the two that are easy to get wrong:
 *   - 0048 uses ALTER TYPE ... ADD VALUE, which cannot execute inside a transaction block, so it
 *     is applied statement by statement.
 *   - 0050 was renumbered after a collision with main's 0047_circles_media_prefix, so the
 *     ordering itself is part of what is being verified.
 */
const root = path.resolve(import.meta.dirname, "..");
const CHAIN = [
  "operations/migrations/0047_circles_media_prefix.sql",
  "operations/migrations/0048_circles_reaction_kinds.sql",
  "operations/migrations/0049_circles_member_audit.sql",
  "operations/migrations/0050_circles_bans_and_shares.sql",
] as const;

/** Splits on statement boundaries while keeping dollar-quoted DO blocks intact. */
function statements(text: string): string[] {
  const out: string[] = [];
  let buffer = "";
  let tag: string | null = null;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("--") && !tag) continue;
    const match = trimmed.match(/\$([a-z_]*)\$/i);
    if (match) {
      if (!tag) tag = match[0];
      else if (match[0] === tag) tag = null;
    }
    buffer += `${line}\n`;
    if (!tag && trimmed.endsWith(";")) {
      out.push(buffer.trim());
      buffer = "";
    }
  }
  if (buffer.trim()) out.push(buffer.trim());
  return out;
}

describe.skipIf(!hasSafetyPostgres)(
  "pending migration chain (real PostgreSQL)",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>> | null = null;

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
    }, 120_000);
    afterAll(async () => {
      await fixture?.stop();
    }, 30_000);

    const approval =
      "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'";

    it("applies 0047 through 0050 in order without error", async () => {
      for (const rel of CHAIN) {
        const sql = readFileSync(path.join(root, rel), "utf8");
        // Every statement needs the session-scoped approval; 0048 also needs one statement per
        // round trip because ALTER TYPE ... ADD VALUE cannot run inside a transaction.
        const parts = rel.includes("0048") ? statements(sql) : [sql];
        for (const part of parts) {
          await fixture!.pool.query(approval);
          await fixture!.pool.query(part.endsWith(";") ? part : `${part};`);
        }
      }
      expect(true).toBe(true);
    });

    it("leaves the schema in the expected post-migration shape", async () => {
      const { rows } = await fixture!.pool.query(`select
        (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'circles_app'
             and c.relname in ('circleBans', 'postShares', 'circleMemberAudit')) as created_tables,
        (select array_length(pg_catalog.enum_range(null::circles_app.reaction_type), 1)) as reaction_kinds,
        (select count(*)::int from pg_constraint
           where conname = 'stories_media_check'
             and pg_get_constraintdef(oid) like '%/media/%') as media_prefix_modernised`);
      expect(rows[0]).toEqual({
        created_tables: 3,
        reaction_kinds: 4,
        media_prefix_modernised: 1,
      });
    });

    it("gives the three new tables row level security", async () => {
      const { rows } = await fixture!.pool.query(`select c.relname
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'circles_app'
          and c.relname in ('circleBans', 'postShares', 'circleMemberAudit')
          and c.relrowsecurity is true
        order by c.relname`);
      expect(rows.map((row: { relname: string }) => row.relname)).toEqual([
        "circleBans",
        "circleMemberAudit",
        "postShares",
      ]);
    });

    it("keeps the member audit append-only for the runtime role", async () => {
      const { rows } = await fixture!.pool.query(`select privilege_type
        from information_schema.role_table_grants
        where table_schema = 'circles_app'
          and table_name = 'circleMemberAudit'
          and grantee = 'circles_app_runtime'
        order by privilege_type`);
      const granted = rows.map(
        (row: { privilege_type: string }) => row.privilege_type,
      );
      expect(granted).toContain("SELECT");
      expect(granted).toContain("INSERT");
      expect(granted).not.toContain("UPDATE");
      expect(granted).not.toContain("DELETE");
    });
  },
);
