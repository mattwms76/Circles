import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startAuthPostgres } from "./helpers/auth-pg-fixture";
import { FOUNDATION_READINESS_SQL } from "../shared/database-foundation-contract.mjs";
import { MANDATORY_COLUMNS_READINESS_SQL } from "../shared/database-mandatory-contract.mjs";
import { DATABASE_READINESS_SQL } from "../server/_core/database-contracts";
import * as shared from "../shared/database-foundation-contract.mjs";
import * as portable from "../scripts/recover-api.mjs";

describe.each([16, 17] as const)(
  "accepted foundation catalog on actual PG%s (reduced historical operations)",
  (major) => {
    let fixture: Awaited<ReturnType<typeof startAuthPostgres>>;
    beforeAll(async () => {
      fixture = await startAuthPostgres(major);
    }, 120_000);
    afterAll(async () => {
      if (fixture) await fixture.stop();
    }, 30_000);
    const ready = async () =>
      (
        await fixture.runtime.query(
          `SELECT ${FOUNDATION_READINESS_SQL} AS ready LIMIT 1`,
        )
      ).rows[0].ready;
    it("accepts actual restricted-role metadata and keeps the single-file recovery gate identical", async () => {
      expect(await ready()).toBe(true);
      expect(portable.FOUNDATION_READINESS_SQL).toBe(
        shared.FOUNDATION_READINESS_SQL,
      );
      expect(portable.FOUNDATION_CATALOG_SHA256).toBe(
        shared.FOUNDATION_CATALOG_SHA256,
      );
      const evidence = (await fixture.runtime.query(DATABASE_READINESS_SQL))
        .rows[0];
      expect(evidence.runtime_role).toBe("circles_app_runtime");
      // The explicitly reduced historical baseline lacks the reviewed initial base deny policies.
      // New feature metadata passes independently, but full operational readiness must stay false.
      expect(evidence.critical_contract_ready).toBe(false);
      expect(evidence.oauth_store_ready).toBe(true);
    });
    it.each([
      [
        "immutable cleanup target update",
        'GRANT UPDATE (room) ON circles_app."liveCleanupJobs" TO circles_app_runtime',
      ],
      [
        "immutable DOB update",
        'GRANT UPDATE ("dateOfBirth") ON circles_app."userAgeRecords" TO circles_app_runtime',
      ],
      [
        "mapping mutation",
        "GRANT UPDATE ON circles_identity.google_subjects TO circles_app_runtime",
      ],
      [
        "anonymous column authority",
        'GRANT UPDATE (uses) ON circles_app."circleInvites" TO anon',
      ],
      [
        "restrictive accepted-only age policy",
        'DROP POLICY age_verification_result_runtime_update ON circles_app."userAgeRecords"',
      ],
      [
        "privacy cascade trigger",
        "DROP TRIGGER circles_privacy_delete_guard ON circles_app.circles",
      ],
      [
        "ban issuer action",
        'ALTER TABLE circles_app."circleBans" DROP CONSTRAINT "circleBans_bannedBy_fkey"',
      ],
      [
        "durable receipt FK",
        'ALTER TABLE circles_publish."commentWriteReceipts" DROP CONSTRAINT comment_write_receipts_content_fkey',
      ],
      [
        "private routine ACL",
        "GRANT EXECUTE ON FUNCTION circles_app.guard_circle_privacy_deletion() TO PUBLIC",
      ],
      [
        "receipt policy drift",
        'ALTER POLICY comment_write_receipts_runtime_select ON circles_publish."commentWriteReceipts" USING (false)',
      ],
    ])("rejects %s without broadening the gate", async (_label, mutation) => {
      const owner = await fixture.owner.connect();
      try {
        await owner.query("BEGIN");
        await owner.query(mutation);
        const result = await owner.query(
          `SELECT ${FOUNDATION_READINESS_SQL} AS ready LIMIT 1`,
        );
        expect(result.rows[0].ready).toBe(false);
      } finally {
        await owner.query("ROLLBACK");
        owner.release();
      }
      expect(await ready()).toBe(true);
    });
    it("cannot hide a missing mandatory durable table behind unrelated high table counts", async () => {
      const owner = await fixture.owner.connect();
      try {
        await owner.query("BEGIN");
        for (let id = 0; id < 40; id++)
          await owner.query(
            `CREATE TABLE circles_app.foundation_unrelated_${id}(id integer); ALTER TABLE circles_app.foundation_unrelated_${id} ENABLE ROW LEVEL SECURITY; GRANT SELECT ON circles_app.foundation_unrelated_${id} TO circles_app_runtime`,
          );
        await owner.query(
          "ALTER TABLE circles_auth.provider_erasure_jobs RENAME TO fixture_hidden_erasure_jobs",
        );
        const result = await owner.query(
          `SELECT ${MANDATORY_COLUMNS_READINESS_SQL} AS mandatory, ${FOUNDATION_READINESS_SQL} AS foundation LIMIT 1`,
        );
        expect(result.rows[0]).toEqual({ mandatory: false, foundation: false });
      } finally {
        await owner.query("ROLLBACK");
        owner.release();
      }
      expect(await ready()).toBe(true);
    });
  },
);
