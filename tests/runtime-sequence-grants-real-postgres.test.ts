import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const MIGRATION =
  "operations/migrations/0054_circles_runtime_sequence_grants_and_deny_policies.sql";

const SEQUENCES = [
  "circleBans_id_seq",
  "circleMemberAudit_id_seq",
  "contentTakedowns_id_seq",
  "directMessageRequests_id_seq",
  "liveViewerMutes_id_seq",
  "postShares_id_seq",
  "safetyAdminActions_id_seq",
  "safetyReports_id_seq",
  "scheduledStreams_id_seq",
  "teenGraduationChoices_id_seq",
  "userBlocks_id_seq",
  "userMutes_id_seq",
];

describe("0054 runtime sequence grants and deny policies (source)", () => {
  const source = readFileSync(MIGRATION, "utf8");

  it("is owner-gated, additive and transactional", () => {
    expect(source).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(source).toContain("BEGIN;");
    expect(source).toContain("COMMIT;");
    const statements = source.replace(/^--.*$/gm, "");
    expect(statements).not.toMatch(/\b(DROP|REVOKE|ALTER|DELETE|TRUNCATE)\b/i);
  });

  it("lists every sequence it grants", () => {
    for (const sequence of SEQUENCES) expect(source).toContain(`'${sequence}'`);
  });
});

describe.skipIf(!hasSafetyPostgres)(
  "0054 runtime sequence grants and deny policies against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
    });

    afterAll(async () => {
      await fixture?.stop();
    });

    it("gives the runtime role USAGE and SELECT on each sequence", async () => {
      const { rows } = await fixture.pool.query<{
        sequence_name: string;
        usage: boolean;
        select: boolean;
      }>(
        `select s.relname as sequence_name,
                pg_catalog.has_sequence_privilege('circles_app_runtime', s.oid, 'USAGE') as usage,
                pg_catalog.has_sequence_privilege('circles_app_runtime', s.oid, 'SELECT') as select
           from pg_catalog.pg_class s
           join pg_catalog.pg_namespace n on n.oid = s.relnamespace
          where n.nspname = 'circles_app' and s.relname = any($1::text[])`,
        [SEQUENCES],
      );
      expect(rows.map((row) => row.sequence_name).sort()).toEqual(
        [...SEQUENCES].sort(),
      );
      for (const row of rows) {
        expect(row.usage).toBe(true);
        expect(row.select).toBe(true);
      }
    });

    it("leaves every circles_app table with the restrictive anon/authenticated deny", async () => {
      const { rows } = await fixture.pool.query<{
        table_name: string;
        permissive: boolean | null;
        roles: string[] | null;
        qual: string | null;
        check: string | null;
      }>(
        `select c.relname as table_name,
                p.polpermissive as permissive,
                array(select pg_catalog.pg_get_userbyid(r) from unnest(p.polroles) r order by 1)::text[] as roles,
                pg_catalog.pg_get_expr(p.polqual, c.oid) as qual,
                pg_catalog.pg_get_expr(p.polwithcheck, c.oid) as check
           from pg_catalog.pg_class c
           join pg_catalog.pg_namespace n on n.oid = c.relnamespace
           left join pg_catalog.pg_policy p
             on p.polrelid = c.oid and p.polname = 'circles_app_deny_anon_authenticated'
          where n.nspname = 'circles_app' and c.relkind = 'r'
            and c.relname = any($1::text[])`,
        [
          [
            "accountSuspensions",
            "circleBans",
            "liveViewerMutes",
            "postShares",
            "rateLimitBuckets",
            "scheduledStreams",
            "teenGraduationChoices",
            "teenGraduationReminders",
            "userAgeRecords",
            "userBlockCutoffs",
          ],
        ],
      );
      expect(rows).toHaveLength(10);
      for (const row of rows) {
        expect(row.permissive).toBe(false);
        expect(row.roles).toEqual(["anon", "authenticated"]);
        expect(row.qual).toBe("false");
        expect(row.check).toBe("false");
      }
    });

    it("is safe to apply again", async () => {
      await fixture.pool.query(
        "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n" +
          readFileSync(MIGRATION, "utf8"),
      );
      const { rows } = await fixture.pool.query<{ count: string }>(
        `select count(*)::text as count from pg_catalog.pg_policy
          where polname = 'circles_app_deny_anon_authenticated'
            and polrelid = 'circles_app."postShares"'::regclass`,
      );
      expect(rows[0]?.count).toBe("1");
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
