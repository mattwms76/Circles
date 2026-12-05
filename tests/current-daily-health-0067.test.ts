import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import {
  buildCurrentDailyHealth,
  CURRENT_DAILY_APPLICATION_COLUMNS,
  CURRENT_DAILY_HEALTH_PREDECESSOR_REPLAY,
} from "../scripts/build-current-daily-health.mjs";
import { withCurrentFeaturePostgres } from "./helpers/release-current-pg-fixture";

const prepared = buildCurrentDailyHealth();
const migrationPath =
  "operations/migrations/0067_circles_ops_current_health.sql";
const metadataSql = `SELECT p.oid, p.proowner, p.proacl::text, p.prosecdef, p.proconfig, p.prosrc,
  pg_catalog.pg_get_functiondef(p.oid) AS definition FROM pg_catalog.pg_proc p
  WHERE p.oid='circles_ops.run_daily_migration_health()'::regprocedure LIMIT 1`;
const boundarySql = `SELECT jsonb_build_object(
  'relations', (SELECT jsonb_agg(to_jsonb(x) ORDER BY schema_name,name) FROM (
    SELECT n.nspname AS schema_name,c.relname AS name,c.oid,c.relowner,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'circles_%' ORDER BY 1,2 LIMIT 1000) x),
  'policies', (SELECT jsonb_agg(to_jsonb(x) ORDER BY polrelid,polname) FROM (
    SELECT polrelid,polname,polcmd,polpermissive,polroles,polqual::text,polwithcheck::text FROM pg_policy ORDER BY 1,2 LIMIT 1000) x),
  'other_routines', (SELECT jsonb_agg(to_jsonb(x) ORDER BY oid) FROM (
    SELECT p.oid,p.proowner,p.proacl::text,p.proconfig,p.prosecdef,md5(p.prosrc) AS body_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname LIKE 'circles_%' AND p.oid<>'circles_ops.run_daily_migration_health()'::regprocedure ORDER BY 1 LIMIT 1000) x)
) AS boundary LIMIT 1`;
async function metadata(owner: Client) {
  return (await owner.query(metadataSql)).rows[0];
}
async function refuse(owner: Client, sql: string, message: string) {
  await expect(owner.query(sql)).rejects.toThrow(message);
  await owner.query("ROLLBACK");
}

describe("0067 exact current daily-health source", () => {
  it("is generated from the actual captured body, not a constructed passing lookalike", () => {
    expect(createHash("md5").update(prepared.body).digest("hex")).toBe(
      "cb79bdc3473cf886fc86d5d6723f9f52",
    );
    expect(readFileSync(migrationPath, "utf8")).toBe(prepared.sql);
    // Revert each approved anchor: EVERY other byte must be the immediate predecessor.
    const reversed = [...prepared.changes]
      .reverse()
      .reduce(
        (value, change) => value.replace(change.after, change.before),
        prepared.afterBody,
      );
    expect(reversed).toBe(prepared.body);
    expect(prepared.sql).not.toMatch(
      /\b(?:GRANT|REVOKE|ALTER TABLE|CREATE POLICY|cron\.(?:schedule|unschedule))\b/,
    );
    const history = prepared.body.slice(
      prepared.body.indexOf("  -- Retention applies only"),
    );
    expect(prepared.afterBody.endsWith(history)).toBe(true);
  });

  for (const major of [16, 17] as const) {
    it(`installs on actual PG${major}, preserves boundaries and rejects unknown lineage/catalog`, async () => {
      await withCurrentFeaturePostgres(major, async ({ owner }) => {
        // Replay actual admitted source bodies, including the receipt reconciliation,
        // then compare EVERY catalog-definition byte with the historical capture.
        // This does not claim missing original admin/public/provider installation.
        for (const source of CURRENT_DAILY_HEALTH_PREDECESSOR_REPLAY)
          await owner.query(readFileSync(source, "utf8"));
        const before = await metadata(owner);
        expect(before.definition).toBe(prepared.definition);
        const boundaryBefore = (await owner.query(boundarySql)).rows[0];
        // Retain a synthetic historical run. No invented provider schedule/catalog is loaded.
        await owner.query(
          `INSERT INTO circles_ops.health_runs(healthy,error_code,checks) VALUES(false,'drift_detected','{"sentinel":"retained"}')`,
        );
        await refuse(
          owner,
          readFileSync(
            "operations/migrations/0022_circles_publish_receipt_primary_key.sql",
            "utf8",
          ),
          "refuses to replace incompatible existing primary key",
        );
        expect(await metadata(owner)).toEqual(before);
        await owner.query("RESET circles.dbpolicy_approval");
        await refuse(
          owner,
          prepared.sql,
          "requires explicit postgres owner approval",
        );
        await owner.query(
          "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
        );
        // Definition, owner ACL, path and overload drift are independent fail-closed gates.
        for (const mutation of [
          prepared.definition.replace(
            "  v_run_id bigint;",
            "  v_run_id bigint; -- drift",
          ),
          "ALTER FUNCTION circles_ops.run_daily_migration_health() SET search_path = public",
          "GRANT EXECUTE ON FUNCTION circles_ops.run_daily_migration_health() TO circles_app_runtime",
          "ALTER FUNCTION circles_ops.run_daily_migration_health() OWNER TO circles_app_runtime",
          "CREATE FUNCTION circles_ops.run_daily_migration_health(integer) RETURNS integer LANGUAGE sql AS 'SELECT $1'",
        ]) {
          await owner.query("BEGIN");
          await owner.query(mutation);
          const changed = await metadata(owner);
          // Strip only transaction envelope to keep mutation under test in this savepoint.
          await owner.query("SAVEPOINT refusal");
          await expect(
            owner.query(
              prepared.sql.replace(/^BEGIN;$/m, "").replace(/^COMMIT;$/m, ""),
            ),
          ).rejects.toThrow(/0067 refuses|0067 requires exactly/);
          await owner.query("ROLLBACK TO SAVEPOINT refusal");
          expect(await metadata(owner)).toEqual(changed);
          await owner.query("ROLLBACK");
          expect(await metadata(owner)).toEqual(before);
        }
        await owner.query(prepared.sql);
        const after = await metadata(owner);
        expect(after).toEqual({
          ...before,
          definition: prepared.afterDefinition,
          prosrc: prepared.afterBody,
        });
        expect((await owner.query(boundarySql)).rows[0]).toEqual(
          boundaryBefore,
        );
        expect(
          (
            await owner.query(
              "SELECT checks FROM circles_ops.health_runs ORDER BY run_id LIMIT 1",
            )
          ).rows[0].checks,
        ).toEqual({ sentinel: "retained" });
        await refuse(owner, prepared.sql, "refuses unknown predecessor");
        expect(await metadata(owner)).toEqual(after);
        const run = (
          await owner.query(
            "SELECT healthy,error_code FROM circles_ops.run_daily_migration_health() LIMIT 1",
          )
        ).rows[0];
        expect(run).toEqual({ healthy: false, error_code: "drift_detected" });
        const checks = (
          await owner.query(
            "SELECT checks FROM circles_ops.health_runs ORDER BY run_id DESC LIMIT 1",
          )
        ).rows[0].checks;
        expect(checks.accepted_0061_0066_catalog).toBe(true);
        const shapes = (
          await owner.query(`SELECT c.relname AS name, array_agg(a.attname::text ORDER BY a.attnum) AS columns
          FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
          WHERE n.nspname='circles_app' AND c.relkind='r' GROUP BY c.relname ORDER BY c.relname LIMIT 100`)
        ).rows;
        const observedShape = Object.fromEntries(
          shapes.map((row) => [row.name, row.columns]),
        );
        expect(observedShape).toEqual(CURRENT_DAILY_APPLICATION_COLUMNS);
        expect(checks.required_table_column_shape).toBe(true);
        expect(checks.all_app_rls_enabled).toBe(true);
        expect(checks.table_privileges_restricted).toBe(true);
        expect(checks.sequence_privileges_restricted).toBe(true);
        expect(checks.identity_sequences_valid).toBe(true);
        expect(checks.operations_boundary_restricted).toBe(true);
        expect(checks.backend_policies_restricted).toBe(false);
        expect(checks.import_marker_matches_manifest).toBe(false);
        console.info(
          JSON.stringify({
            fixture: `synthetic-PG${major}`,
            checks,
            full_original_lineage_replayed: false,
          }),
        );
        // A reduced fixture MUST NOT be turned healthy by this successor.
        await owner.query("BEGIN");
        await owner.query(
          'ALTER TABLE circles_app."circleInvites" ADD COLUMN unreviewed text',
        );
        await owner.query(
          "SELECT healthy FROM circles_ops.run_daily_migration_health() LIMIT 1",
        );
        const drift = (
          await owner.query(
            "SELECT checks FROM circles_ops.health_runs ORDER BY run_id DESC LIMIT 1",
          )
        ).rows[0].checks;
        expect(drift.accepted_0061_0066_catalog).toBe(false);
        expect(drift.required_table_column_shape).toBe(false);
        await owner.query("ROLLBACK");
        await owner.query("BEGIN");
        await owner.query(
          'GRANT UPDATE ON circles_app."circleInvites" TO circles_app_runtime',
        );
        await owner.query(
          "SELECT healthy FROM circles_ops.run_daily_migration_health() LIMIT 1",
        );
        const grantDrift = (
          await owner.query(
            "SELECT checks FROM circles_ops.health_runs ORDER BY run_id DESC LIMIT 1",
          )
        ).rows[0].checks;
        expect(grantDrift.accepted_0061_0066_catalog).toBe(false);
        expect(grantDrift.table_privileges_restricted).toBe(false);
        await owner.query("ROLLBACK");
      });
    }, 120_000);
  }
});
