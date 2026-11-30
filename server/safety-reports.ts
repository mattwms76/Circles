import { and, eq, gt, sql } from "drizzle-orm";
import {
  safetyReportAttempts,
  safetyReports,
  type SafetyTargetType,
} from "../drizzle/safety-schema";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { apiError } from "./api-error";

type Db = CirclesDatabase | CirclesTransaction;

/** Reports one person can file in any rolling 24 hours. Re-reports count too. */
export const SAFETY_REPORTS_PER_DAY = 30;

/**
 * Files (or refreshes) one reporter's report about one target in the platform safety queue.
 * An admin's resolution (actioned or dismissed) is never overwritten by a re-report: the
 * re-report only refreshes the reason on a report that is still open, and counts against
 * the reporter's daily budget like any new report. Reopening a resolved report would let a
 * reporter permanently block the subject's account deletion (deletion refuses while an
 * open report exists) and silently reverse moderation decisions.
 * Callers must have checked the reporter may see the target.
 */
export async function upsertSafetyReport(
  db: Db,
  report: {
    reporterId: number;
    targetType: SafetyTargetType;
    targetId: number;
    subjectUserId: number;
    reason: string;
  },
): Promise<void> {
  const reason = report.reason.trim();
  // Serialise one reporter's filings so two parallel reports cannot both read a count
  // under the limit and both get through. Taken for the rest of the caller's transaction.
  await db.execute(
    sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.safety-report-rate:' || ${report.reporterId}::text, 0))`,
  );
  // Every filing counts, a re-report included, so the budget measures what the reporter has
  // actually done rather than how many distinct reports exist.
  const recent = await db
    .select({ total: sql<number>`count(*)` })
    .from(safetyReportAttempts)
    .where(
      and(
        eq(safetyReportAttempts.reporterId, report.reporterId),
        gt(safetyReportAttempts.createdAt, sql`now() - interval '24 hours'`),
      ),
    );
  if (Number(recent[0]?.total ?? 0) >= SAFETY_REPORTS_PER_DAY) {
    apiError(
      "TOO_MANY_REQUESTS",
      "You've sent a lot of reports today. Try again tomorrow.",
    );
  }
  await db.insert(safetyReportAttempts).values({
    reporterId: report.reporterId,
    targetType: report.targetType,
    targetId: report.targetId,
  });
  await db
    .insert(safetyReports)
    .values({ ...report, reason, status: "open" })
    .onConflictDoUpdate({
      target: [
        safetyReports.reporterId,
        safetyReports.targetType,
        safetyReports.targetId,
      ],
      set: {
        reason,
        subjectUserId: report.subjectUserId,
        updatedAt: new Date(),
      },
    });
}
