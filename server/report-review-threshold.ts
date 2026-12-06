import { sql, type SQL } from "drizzle-orm";
import { isRecord } from "../shared/guards";
import { MODERATION_PAGE_MAX } from "../shared/moderation";
import {
  readReportReviewThresholdSeal,
  reportThresholdRows,
} from "./report-review-threshold-seal";

export type ReportThresholdExecutor = { execute(query: SQL): Promise<unknown> };
export type ReportReviewFlag = {
  reviewRequired: boolean | null;
  reviewThreshold: number | null;
  currentOpenReportCount: number | null;
};

export function validReportThreshold(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 100
  );
}

/**
 * Optional reader inside an existing READ COMMITTED transaction. No cache, default,
 * receipt, G06 opt-in or report-path dependency. SAVEPOINT recovers SQL errors so a
 * missing/drifted reader does not poison the authorized queue/detail transaction.
 * If recovery itself fails, the transaction fails rather than advertising a result.
 */
export async function readCurrentReportReviewThreshold(
  tx: ReportThresholdExecutor,
): Promise<number | null> {
  await tx.execute(sql`SAVEPOINT report_review_threshold_read`);
  try {
    let threshold: number | null = null;
    if (await readReportReviewThresholdSeal(tx)) {
      const result = reportThresholdRows(
        await tx.execute(sql`
        SELECT circles_admin.read_mobile_report_review_threshold_v1() AS threshold LIMIT 1
      `),
      );
      if (
        result.length === 1 &&
        isRecord(result[0]) &&
        validReportThreshold(result[0].threshold)
      ) {
        threshold = result[0].threshold;
      }
    }
    await tx.execute(sql`RELEASE SAVEPOINT report_review_threshold_read`);
    return threshold;
  } catch {
    await tx.execute(sql`ROLLBACK TO SAVEPOINT report_review_threshold_read`);
    await tx.execute(sql`RELEASE SAVEPOINT report_review_threshold_read`);
    return null;
  }
}

/** Final outcomes never reopen. Null is not below-threshold or legacy3 acceptance. */
export function deriveReportReviewFlag(
  status: string,
  currentOpenReportCount: number | null,
  threshold: number | null,
): ReportReviewFlag {
  if (status === "kept" || status === "removed") {
    return {
      reviewRequired: false,
      reviewThreshold: threshold,
      currentOpenReportCount: null,
    };
  }
  const countValid =
    typeof currentOpenReportCount === "number" &&
    Number.isSafeInteger(currentOpenReportCount) &&
    currentOpenReportCount >= 0;
  return {
    reviewRequired:
      status === "open" && countValid && validReportThreshold(threshold)
        ? currentOpenReportCount >= threshold
        : null,
    reviewThreshold: validReportThreshold(threshold) ? threshold : null,
    currentOpenReportCount: countValid ? currentOpenReportCount : null,
  };
}

/**
 * reports has no status column: its unique (postId,reporterId) rows are current
 * reports for an open circle case. Do not use the historical case.reportCount:
 * deleting a reporter cascades reports without updating that stored aggregate.
 * One bounded grouped read for at most the current queue page; no reporter IDs
 * or content leave this function. Final cases do not contribute open reports.
 */
export async function readCurrentOpenReportCounts(
  tx: ReportThresholdExecutor,
  cases: readonly { sourcePostId: number; status: string }[],
): Promise<Map<number, number>> {
  if (cases.length > MODERATION_PAGE_MAX)
    throw new Error("Threshold page is unbounded");
  const ids = [
    ...new Set(
      cases
        .filter((row) => row.status === "open")
        .map((row) => row.sourcePostId),
    ),
  ];
  if (
    ids.some((id) => !Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647)
  ) {
    throw new Error("Invalid threshold target");
  }
  if (!ids.length) return new Map();
  const result = reportThresholdRows(
    await tx.execute(sql`
    SELECT r."postId" AS "postId", count(DISTINCT r."reporterId")::integer AS count
    FROM circles_app.reports r
    WHERE r."postId" IN (${sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    )})
    GROUP BY r."postId" LIMIT ${MODERATION_PAGE_MAX}
  `),
  );
  const counts = new Map(ids.map((id) => [id, 0]));
  if (result.length > ids.length)
    throw new Error("Unexpected report count projection");
  const seen = new Set<number>();
  for (const row of result) {
    if (
      !isRecord(row) ||
      typeof row.postId !== "number" ||
      !counts.has(row.postId) ||
      seen.has(row.postId) ||
      typeof row.count !== "number" ||
      !Number.isSafeInteger(row.count) ||
      row.count < 0
    ) {
      throw new Error("Malformed report count projection");
    }
    seen.add(row.postId);
    counts.set(row.postId, row.count);
  }
  return counts;
}
