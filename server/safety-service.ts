import { TRPCError } from "@trpc/server";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  sql,
} from "drizzle-orm";
import { circles, comments, messages, posts, users } from "../drizzle/schema";
import { activeHostLeases, liveSignals, streams } from "../drizzle/live-schema";
import {
  accountSuspensions,
  contentTakedowns,
  safetyAdminActions,
  safetyReports,
  type SafetyTargetType,
  type TakedownTargetType,
} from "../drizzle/safety-schema";
import { type CirclesDatabase, type CirclesTransaction } from "./db";
import { requireDb } from "./require-db";
import {
  isCircleSpaceVisibleToViewer,
  isTakenDown,
  isUserVisibleToViewer,
} from "./age-space";
import { isBlockedEitherWay } from "./dm-safety-service";
import { upsertSafetyReport } from "./safety-reports";
import { reportableTargetSubject } from "./social-service";

type Db = CirclesDatabase | CirclesTransaction;

function fail(code: TRPCError["code"], message: string): never {
  throw new TRPCError({ code, message });
}

async function liveStreamSubject(
  db: Db,
  userId: number,
  streamId: number,
): Promise<number> {
  const rows = await db
    .select({
      hostId: streams.hostId,
      circleId: streams.circleId,
      space: circles.space,
    })
    .from(streams)
    .leftJoin(circles, eq(circles.id, streams.circleId))
    .where(eq(streams.id, streamId))
    .limit(1);
  const stream = rows[0];
  if (
    !stream ||
    stream.hostId === null ||
    (await isTakenDown(db, "live_stream", streamId))
  ) {
    fail("NOT_FOUND", "Live stream not found.");
  }
  if (stream.hostId === userId)
    fail("BAD_REQUEST", "You cannot report yourself");
  const hostOk =
    (await isUserVisibleToViewer(db, userId, stream.hostId)) ||
    (await isBlockedEitherWay(db, userId, stream.hostId));
  const circleOk =
    stream.circleId === null ||
    (await isCircleSpaceVisibleToViewer(db, userId, stream.space ?? null));
  if (!hostOk || !circleOk) fail("NOT_FOUND", "Live stream not found.");
  return stream.hostId;
}

/** Any signed-in member can report a global post, comment, DM, person or live stream. */
export async function submitSafetyReport(
  userId: number,
  targetType: SafetyTargetType,
  targetId: number,
  reason: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  const subjectUserId =
    targetType === "live_stream"
      ? await liveStreamSubject(db, userId, targetId)
      : await reportableTargetSubject(userId, targetType, targetId);
  await upsertSafetyReport(db, {
    reporterId: userId,
    targetType,
    targetId,
    subjectUserId,
    reason,
  });
  return { success: true };
}

export type SafetyQueueItem = {
  id: number;
  targetType: SafetyTargetType;
  targetId: number;
  /** Null when the person the report was about has since deleted their account. */
  subjectUserId: number | null;
  subjectName: string;
  /** Null when the reporter has since deleted their account. */
  reporterId: number | null;
  reason: string;
  status: string;
  createdAt: string;
  /** Open reports from anyone about the same target. */
  openReportsOnTarget: number;
  /** Short text of the reported content, for the reviewer only. */
  preview: string | null;
  takenDown: boolean;
  subjectSuspended: boolean;
};

async function targetPreview(
  db: Db,
  targetType: SafetyTargetType,
  targetId: number,
): Promise<string | null> {
  const clip = (value: string | null | undefined) =>
    value == null ? null : value.slice(0, 280);
  if (targetType === "post") {
    const rows = await db
      .select({ text: posts.text })
      .from(posts)
      .where(eq(posts.id, targetId))
      .limit(1);
    return clip(rows[0]?.text);
  }
  if (targetType === "comment") {
    const rows = await db
      .select({ text: comments.text })
      .from(comments)
      .where(eq(comments.id, targetId))
      .limit(1);
    return clip(rows[0]?.text);
  }
  if (targetType === "message") {
    const rows = await db
      .select({ text: messages.text })
      .from(messages)
      .where(eq(messages.id, targetId))
      .limit(1);
    return clip(rows[0]?.text);
  }
  if (targetType === "live_stream") {
    const rows = await db
      .select({ title: streams.title })
      .from(streams)
      .where(eq(streams.id, targetId))
      .limit(1);
    return clip(rows[0]?.title);
  }
  const rows = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);
  return clip(rows[0]?.name);
}

/** Platform admin safety queue, newest first. */
export async function listSafetyQueue(input: {
  status?: "open" | "actioned" | "dismissed";
  cursor?: number;
  limit?: number;
}): Promise<{ items: SafetyQueueItem[]; nextCursor: number | null }> {
  const db = await requireDb();
  const limit = Math.min(Math.max(input.limit ?? 25, 1), 100);
  const rows = await db
    .select({
      report: safetyReports,
      subjectName: users.name,
    })
    .from(safetyReports)
    // Left join: a reviewed report stays visible after its subject deletes their account.
    .leftJoin(users, eq(users.id, safetyReports.subjectUserId))
    .where(
      and(
        eq(safetyReports.status, input.status ?? "open"),
        input.cursor ? lt(safetyReports.id, input.cursor) : undefined,
      ),
    )
    .orderBy(desc(safetyReports.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const items: SafetyQueueItem[] = [];
  for (const { report, subjectName } of page) {
    const [openCount, suspended, takenDown, preview] = await Promise.all([
      db
        .select({ total: sql<number>`count(*)` })
        .from(safetyReports)
        .where(
          and(
            eq(safetyReports.targetType, report.targetType),
            eq(safetyReports.targetId, report.targetId),
            eq(safetyReports.status, "open"),
          ),
        ),
      report.subjectUserId === null
        ? Promise.resolve([])
        : db
            .select({ userId: accountSuspensions.userId })
            .from(accountSuspensions)
            .where(
              and(
                eq(accountSuspensions.userId, report.subjectUserId),
                isNull(accountSuspensions.liftedAt),
              ),
            )
            .limit(1),
      report.targetType === "user"
        ? Promise.resolve(false)
        : isTakenDown(db, report.targetType, report.targetId),
      targetPreview(db, report.targetType, report.targetId),
    ]);
    items.push({
      id: report.id,
      targetType: report.targetType,
      targetId: report.targetId,
      subjectUserId: report.subjectUserId,
      subjectName: subjectName?.trim() || "Circles member",
      reporterId: report.reporterId,
      reason: report.reason,
      status: report.status,
      createdAt: report.createdAt.toISOString(),
      openReportsOnTarget: Number(openCount[0]?.total ?? 0),
      preview,
      takenDown,
      subjectSuspended: suspended.length > 0,
    });
  }
  return {
    items,
    nextCursor:
      rows.length > limit ? (page[page.length - 1]?.report.id ?? null) : null,
  };
}

async function recordAdminAction(
  tx: CirclesTransaction,
  action: {
    adminId: number;
    action: "dismiss" | "takedown" | "restore" | "suspend" | "unsuspend";
    targetType: string;
    targetId: number;
    reportId?: number | null;
    note?: string | null;
  },
) {
  await tx.insert(safetyAdminActions).values({
    ...action,
    reportId: action.reportId ?? null,
    note: action.note?.trim() || null,
  });
}

/** Ends live streams immediately (used by takedown and suspension). */
async function endStreams(tx: CirclesTransaction, streamIds: number[]) {
  if (!streamIds.length) return;
  await tx
    .update(streams)
    .set({ status: "ended", endedAt: new Date() })
    .where(and(inArray(streams.id, streamIds), eq(streams.status, "live")));
  await tx.delete(liveSignals).where(inArray(liveSignals.streamId, streamIds));
  await tx
    .update(activeHostLeases)
    .set({ streamId: null, lastHeartbeatAt: null })
    .where(inArray(activeHostLeases.streamId, streamIds));
}

async function takedownWithTx(
  tx: CirclesTransaction,
  adminId: number,
  targetType: TakedownTargetType,
  targetId: number,
  reason: string,
  reportId: number | null,
) {
  if ((await targetPreview(tx, targetType, targetId)) === null) {
    fail("NOT_FOUND", "Content not found");
  }
  await tx
    .insert(contentTakedowns)
    .values({
      targetType,
      targetId,
      reason: reason.trim(),
      source: "admin",
      takenDownBy: adminId,
    })
    // Content a circle moderator already removed is taken over, so the admin decision is what
    // stands (an overturned circle appeal no longer lifts it). Author deletions stay as they are.
    .onConflictDoUpdate({
      target: [contentTakedowns.targetType, contentTakedowns.targetId],
      set: {
        reason: reason.trim(),
        source: "admin",
        takenDownBy: adminId,
        // A takedown that was lifted earlier is the same record, back in force.
        liftedAt: null,
        liftedBy: null,
      },
      setWhere: ne(contentTakedowns.source, "author_deleted"),
    });
  if (targetType === "live_stream") await endStreams(tx, [targetId]);
  await recordAdminAction(tx, {
    adminId,
    action: "takedown",
    targetType,
    targetId,
    reportId,
    note: reason,
  });
}

async function suspendWithTx(
  tx: CirclesTransaction,
  adminId: number,
  userId: number,
  reason: string,
  reportId: number | null,
) {
  if (userId === adminId)
    fail("BAD_REQUEST", "You cannot suspend your own account");
  const target = await tx
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!target[0]) fail("NOT_FOUND", "Account not found");
  if (target[0].role === "admin") {
    fail(
      "FORBIDDEN",
      "Admin accounts must be demoted by an operator before suspension",
    );
  }
  // A suspension that was lifted earlier is re-opened (one record per account); one still in
  // force is left exactly as it is.
  await tx
    .insert(accountSuspensions)
    .values({ userId, reason: reason.trim(), suspendedBy: adminId })
    .onConflictDoUpdate({
      target: accountSuspensions.userId,
      set: {
        reason: reason.trim(),
        suspendedBy: adminId,
        createdAt: new Date(),
        liftedAt: null,
        liftedBy: null,
      },
      setWhere: isNotNull(accountSuspensions.liftedAt),
    });
  const live = await tx
    .select({ id: streams.id })
    .from(streams)
    .where(and(eq(streams.hostId, userId), eq(streams.status, "live")));
  await endStreams(
    tx,
    live.map((row) => row.id),
  );
  await recordAdminAction(tx, {
    adminId,
    action: "suspend",
    targetType: "user",
    targetId: userId,
    reportId,
    note: reason,
  });
}

async function closeReportsOnTarget(
  tx: CirclesTransaction,
  adminId: number,
  targetType: SafetyTargetType,
  targetId: number,
  status: "actioned" | "dismissed",
  note: string | undefined,
) {
  await tx
    .update(safetyReports)
    .set({
      status,
      reviewedBy: adminId,
      reviewedAt: new Date(),
      resolutionNote: note?.trim() || null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(safetyReports.targetType, targetType),
        eq(safetyReports.targetId, targetId),
        eq(safetyReports.status, "open"),
      ),
    );
}

/**
 * Resolves a report. `takedown` removes the reported content for everyone; `suspend` suspends
 * the person responsible. Every open report on the same target is closed with the same outcome.
 */
export async function resolveSafetyReport(
  adminId: number,
  input: {
    reportId: number;
    action: "dismiss" | "takedown" | "suspend";
    note?: string;
  },
): Promise<{ status: "actioned" | "dismissed" }> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(safetyReports)
      .where(eq(safetyReports.id, input.reportId))
      .limit(1)
      .for("update");
    const report = rows[0];
    if (!report) fail("NOT_FOUND", "Report not found");
    const note = input.note ?? report.reason;
    if (input.action === "takedown") {
      if (report.targetType === "user") {
        fail("BAD_REQUEST", "Use suspend for reports about a person");
      }
      await takedownWithTx(
        tx,
        adminId,
        report.targetType,
        report.targetId,
        note,
        report.id,
      );
    } else if (input.action === "suspend") {
      if (report.subjectUserId === null) {
        fail("NOT_FOUND", "This account no longer exists");
      }
      await suspendWithTx(tx, adminId, report.subjectUserId, note, report.id);
    } else {
      await recordAdminAction(tx, {
        adminId,
        action: "dismiss",
        targetType: report.targetType,
        targetId: report.targetId,
        reportId: report.id,
        note: input.note,
      });
    }
    const status = input.action === "dismiss" ? "dismissed" : "actioned";
    await closeReportsOnTarget(
      tx,
      adminId,
      report.targetType,
      report.targetId,
      status,
      input.note,
    );
    return { status };
  });
}

export async function takedownContent(
  adminId: number,
  targetType: TakedownTargetType,
  targetId: number,
  reason: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    await takedownWithTx(tx, adminId, targetType, targetId, reason, null);
    await closeReportsOnTarget(
      tx,
      adminId,
      targetType,
      targetId,
      "actioned",
      reason,
    );
  });
  return { success: true };
}

/** Reverses a takedown (for appeals). A taken-down live stream stays ended. */
export async function restoreContent(
  adminId: number,
  targetType: TakedownTargetType,
  targetId: number,
  note?: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    // Lifted, not erased: the takedown stays on record (the runtime role cannot delete it).
    await tx
      .update(contentTakedowns)
      .set({ liftedAt: new Date(), liftedBy: adminId })
      .where(
        and(
          eq(contentTakedowns.targetType, targetType),
          eq(contentTakedowns.targetId, targetId),
          isNull(contentTakedowns.liftedAt),
          // Something its author deleted stays deleted.
          ne(contentTakedowns.source, "author_deleted"),
        ),
      );
    await recordAdminAction(tx, {
      adminId,
      action: "restore",
      targetType,
      targetId,
      note,
    });
  });
  return { success: true };
}

export async function suspendAccount(
  adminId: number,
  userId: number,
  reason: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    await suspendWithTx(tx, adminId, userId, reason, null);
    await closeReportsOnTarget(tx, adminId, "user", userId, "actioned", reason);
  });
  return { success: true };
}

export async function unsuspendAccount(
  adminId: number,
  userId: number,
  note?: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    // Lifted, not erased: the suspension stays on record (the runtime role cannot delete it).
    await tx
      .update(accountSuspensions)
      .set({ liftedAt: new Date(), liftedBy: adminId })
      .where(
        and(
          eq(accountSuspensions.userId, userId),
          isNull(accountSuspensions.liftedAt),
        ),
      );
    await recordAdminAction(tx, {
      adminId,
      action: "unsuspend",
      targetType: "user",
      targetId: userId,
      note,
    });
  });
  return { success: true };
}
