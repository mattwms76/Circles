import { TRPCError } from "@trpc/server";
import { and, eq, gt, sql } from "drizzle-orm";
import { safetyReports, type SafetyTargetType } from "../drizzle/safety-schema";
import type { CirclesDatabase, CirclesTransaction } from "./db";

type Db = CirclesDatabase | CirclesTransaction;

/** New platform reports one person can file in any rolling 24 hours (re-reports don't count). */
export const SAFETY_REPORTS_PER_DAY = 30;

/**
 * Files (or refreshes) one reporter's report about one target in the platform safety queue.
 * Re-reporting updates the reason and re-opens a report an admin had already dismissed.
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
  const existing = await db
    .select({ id: safetyReports.id })
    .from(safetyReports)
    .where(
      and(
        eq(safetyReports.reporterId, report.reporterId),
        eq(safetyReports.targetType, report.targetType),
        eq(safetyReports.targetId, report.targetId),
      ),
    )
    .limit(1);
  if (!existing[0]) {
    const recent = await db
      .select({ total: sql<number>`count(*)` })
      .from(safetyReports)
      .where(
        and(
          eq(safetyReports.reporterId, report.reporterId),
          gt(safetyReports.createdAt, sql`now() - interval '24 hours'`),
        ),
      );
    if (Number(recent[0]?.total ?? 0) >= SAFETY_REPORTS_PER_DAY) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: "You've sent a lot of reports today. Try again tomorrow.",
      });
    }
  }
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
        status: "open",
        updatedAt: new Date(),
        reviewedBy: null,
        reviewedAt: null,
        resolutionNote: null,
      },
    });
}
