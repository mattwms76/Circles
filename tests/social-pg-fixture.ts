import type { ApprovedProductsFixtureCohort } from "./helpers/approved-products-source-fixture";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

/** Current API SQL uses the complete approved PG17.11 contract, never a PG16 column patch. */
export const hasSocialPostgres17 = hasSafetyPostgres;
export type SqlHook = (
  sql: string,
  values: readonly unknown[],
) => Promise<void>;

export async function startSocialPostgresFixture(
  cohort:
    | ApprovedProductsFixtureCohort
    | "source-b22-before-0058" = "approved-products-without-old-hold",
) {
  const fixture = await startSafetyPostgres(cohort);
  return {
    ...fixture,
    /** Explicit synthetic data seeding, not catalog triggers or additional runtime grants. */
    async seedAdultAges() {
      await fixture.pool.query(`
        INSERT INTO circles_app."userAgeRecords"
          ("userId","dateOfBirth",status,"verificationMethod","verificationStatus")
        SELECT id,'1990-01-01','accepted','self_declared','self_declared'
        FROM circles_app.users ON CONFLICT DO NOTHING;
      `);
    },
  };
}
