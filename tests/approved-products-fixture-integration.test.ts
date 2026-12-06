import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APPROVED_PRODUCTS_READINESS_SQL } from "../server/_core/approved-products-operations-contract";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

/** Actual test fixture integration, not provider/native/deployment or historical PG16 proof. */
describe.skipIf(!hasSafetyPostgres)(
  "whole approved product PostgreSQL17.11 fixture contract",
  () => {
    it.each([
      "approved-products-with-old-hold",
      "approved-products-without-old-hold",
    ] as const)(
      "%s keeps the complete catalog, protected flags and scoped runtime authority",
      async (cohort) => {
        const fixture = await startSafetyPostgres(cohort);
        try {
          expect(fixture.version).toBe("17.11");
          expect(fixture.installation?.installers).toHaveLength(
            cohort === "approved-products-with-old-hold" ? 20 : 19,
          );
          const catalog = await fixture.pool.query(`SELECT
          (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'circles_%' AND c.relkind='r') AS private_tables,
          (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'circles_%' AND c.relkind='S') AS private_sequences,
          (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_app' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity) AS force_app_tables,
          (SELECT count(*)::int FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_app' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped) AS app_columns,
          current_setting('listen_addresses') AS listen_addresses LIMIT 1`);
          expect(catalog.rows).toEqual([
            {
              private_tables: 72,
              private_sequences: 39,
              force_app_tables: 49,
              app_columns: 322,
              listen_addresses: "",
            },
          ]);
          const roles = await fixture.pool.query(
            `SELECT rolname,rolsuper,rolcanlogin,rolbypassrls,rolinherit FROM pg_roles WHERE rolname IN ('postgres','circles_app_runtime') ORDER BY rolname LIMIT 2`,
          );
          expect(roles.rows).toEqual([
            {
              rolname: "circles_app_runtime",
              rolsuper: false,
              rolcanlogin: false,
              rolbypassrls: false,
              rolinherit: false,
            },
            {
              rolname: "postgres",
              rolsuper: false,
              rolcanlogin: true,
              rolbypassrls: true,
              rolinherit: true,
            },
          ]);
          const client = await fixture.pool.connect();
          try {
            await client.query("BEGIN; SET LOCAL ROLE circles_app_runtime");
            expect(
              (await client.query(APPROVED_PRODUCTS_READINESS_SQL)).rows,
            ).toEqual([{ ready: true }]);
            const grants = await client.query(`SELECT
            has_column_privilege(current_user,'circles_app.users','operatorVerified','INSERT') AS badge_insert,
            has_column_privilege(current_user,'circles_app.users','operatorVerified','UPDATE') AS badge_update,
            has_column_privilege(current_user,'circles_app.circles','paused','INSERT') AS pause_insert,
            has_column_privilege(current_user,'circles_app.circles','paused','UPDATE') AS pause_update,
            has_column_privilege(current_user,'circles_app.users','name','INSERT') AS old_insert,
            has_column_privilege(current_user,'circles_app.circles','name','UPDATE') AS old_update LIMIT 1`);
            expect(grants.rows).toEqual([
              {
                badge_insert: false,
                badge_update: false,
                pause_insert: false,
                pause_update: false,
                old_insert: true,
                old_update: true,
              },
            ]);
            await client.query(
              "ROLLBACK; BEGIN; SET LOCAL ROLE circles_app_runtime",
            );
            await expect(
              client.query(
                'UPDATE circles_app.users SET "operatorVerified"=true',
              ),
            ).rejects.toMatchObject({ code: "42501" });
            await client.query(
              "ROLLBACK; BEGIN; SET LOCAL ROLE circles_app_runtime",
            );
            await expect(
              client.query("UPDATE circles_app.circles SET paused=true"),
            ).rejects.toMatchObject({ code: "42501" });
          } finally {
            await client.query("ROLLBACK");
            client.release();
          }
          expect(
            (
              await fixture.pool.query(
                "SELECT circles_ops.approved_products_catalog_exact() AS ready LIMIT 1",
              )
            ).rows,
          ).toEqual([{ ready: true }]);
        } finally {
          await fixture.stop();
        }
        expect(existsSync(fixture.root)).toBe(false);
      },
      120_000,
    );
  },
);
