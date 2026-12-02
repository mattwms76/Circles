import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const MIGRATION = "operations/migrations/0055_circles_fk_covering_indexes.sql";

/** [table, foreign-key column, index name] for each index 0055 adds. */
const INDEXES: [string, string, string][] = [
  ["accountSuspensions", "suspendedBy", "account_suspensions_suspended_by_idx"],
  ["activeHostLeases", "streamId", "active_host_leases_stream_id_idx"],
  ["circleBans", "bannedBy", "circle_bans_banned_by_idx"],
  ["circleMemberAudit", "actorId", "circle_member_audit_actor_id_idx"],
  ["contentTakedowns", "takenDownBy", "content_takedowns_taken_down_by_idx"],
  ["liveSignals", "streamId", "live_signals_stream_id_idx"],
  ["liveViewerMutes", "mutedBy", "live_viewer_mutes_muted_by_idx"],
  ["moderationAppeals", "authorId", "moderation_appeals_author_id_idx"],
  ["moderationAppeals", "decidedById", "moderation_appeals_decided_by_id_idx"],
  ["safetyAdminActions", "adminId", "safety_admin_actions_admin_id_idx"],
  ["safetyReports", "reviewedBy", "safety_reports_reviewed_by_idx"],
  ["safetyReports", "subjectUserId", "safety_reports_subject_user_id_idx"],
  ["scheduledStreams", "circleId", "scheduled_streams_circle_id_idx"],
  [
    "scheduledStreams",
    "startedStreamId",
    "scheduled_streams_started_stream_id_idx",
  ],
  ["streams", "circleId", "streams_circle_id_idx"],
  ["streams", "hostId", "streams_host_id_idx"],
  [
    "teenGraduationChoices",
    "circleId",
    "teen_graduation_choices_circle_id_idx",
  ],
  [
    "teenGraduationChoices",
    "movedCircleId",
    "teen_graduation_choices_moved_circle_id_idx",
  ],
];

/**
 * Foreign keys on the given circles_app tables whose columns are not the leading columns of
 * any index. Scoped to the 0055 tables: four other circles_app FKs (circles.pinnedPostId,
 * comments.authorId, moderationCases.subjectUserId, reports.reporterId) are covered in
 * production by DB-07 and earlier indexes that sit outside this fixture's migration chain.
 */
const UNINDEXED_FOREIGN_KEYS = `
  select c.conrelid::regclass::text as table_name, c.conname as constraint_name
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_namespace n on n.oid = c.connamespace
   where c.contype = 'f' and n.nspname = 'circles_app'
     and c.conrelid in (select pg_catalog.to_regclass(pg_catalog.format('circles_app.%I', t)) from unnest($1::text[]) t)
     and not exists (
       select 1 from pg_catalog.pg_index i
        where i.indrelid = c.conrelid
          and (i.indkey::int2[])[0:pg_catalog.array_length(c.conkey, 1) - 1] = c.conkey
     )
   order by 1, 2`;

describe("0055 foreign-key covering indexes (source)", () => {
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

  it("creates exactly one plain index per listed foreign-key column", () => {
    const created = [
      ...source.matchAll(
        /CREATE INDEX IF NOT EXISTS "([a-z_]+)"\s+ON circles_app\."(\w+)" \("(\w+)"\);/g,
      ),
    ].map(([, name, table, column]) => [table, column, name]);
    expect(created).toEqual(INDEXES);
    for (const [, , name] of INDEXES)
      expect(name.length).toBeLessThanOrEqual(63);
  });
});

describe.skipIf(!hasSafetyPostgres)(
  "0055 foreign-key covering indexes against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
    });

    afterAll(async () => {
      await fixture?.stop();
    });

    it("leaves no foreign key on the 0055 tables without a covering index", async () => {
      const { rows } = await fixture.pool.query(UNINDEXED_FOREIGN_KEYS, [
        [...new Set(INDEXES.map(([table]) => table))],
      ]);
      expect(rows).toEqual([]);
    });

    it("installs each index on the intended column", async () => {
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
        [INDEXES.map(([, , name]) => name)],
      );
      expect(rows).toHaveLength(INDEXES.length);
      for (const [table, column, name] of INDEXES) {
        const row = rows.find((candidate) => candidate.index_name === name);
        expect(row?.table_name).toBe(table);
        expect(row?.definition).toContain(`USING btree ("${column}")`);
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
        [INDEXES.map(([, , name]) => name)],
      );
      expect(rows[0]?.count).toBe(String(INDEXES.length));
    });

    it("refuses to run without owner approval", async () => {
      // A dedicated connection, discarded afterwards: the failed BEGIN block leaves it aborted.
      const client = await fixture.pool.connect();
      try {
        await expect(
          client.query(
            "RESET circles.dbpolicy_approval;\n" +
              readFileSync(MIGRATION, "utf8"),
          ),
        ).rejects.toThrow(/explicit postgres owner approval/);
      } finally {
        client.release(true);
      }
    });
  },
);
