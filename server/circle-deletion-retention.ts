import { sql } from "drizzle-orm";
import { apiError } from "./api-error";
import type { CirclesTransaction } from "./db";

/** Caller holds the circle FOR UPDATE, before touching leases, streams or child content. */
export async function assertCircleDeletionRetentionReleased(
  tx: CirclesTransaction,
  circleId: number,
): Promise<void> {
  const readiness = await tx.execute<{ ready: boolean }>(sql`
    select pg_catalog.to_regprocedure('circles_app.circle_has_retained_evidence(integer)') is not null as ready limit 1
  `);
  if (readiness.rows[0]?.ready !== true) {
    apiError(
      "PRECONDITION_FAILED",
      "Circle deletion is unavailable until privacy retention checks are ready.",
    );
  }
  const result = await tx.execute<{ held: boolean }>(sql`
    select circles_app.circle_has_retained_evidence(${circleId}::integer) as held limit 1
  `);
  if (result.rows[0]?.held !== false) {
    apiError(
      "PRECONDITION_FAILED",
      "This circle has content under review or retained for an appeal. It cannot be deleted until that review and retention have ended.",
    );
  }
}
