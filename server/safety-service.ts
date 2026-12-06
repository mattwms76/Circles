import { TRPCError } from "@trpc/server";
import { and, desc, eq, isNull, lt, ne, sql } from "drizzle-orm";
import { stories } from "../drizzle/stories-schema";
import { circles, comments, messages, posts, users } from "../drizzle/schema";
import { streams } from "../drizzle/live-schema";
import {
  endLiveStreamsInTransaction,
  endLiveStreamsForHostInTransaction,
  finalizeEndedStreamsPostCommit,
  type EndedStreamNotice,
} from "./live-stream-ending";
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
  viewerSharesAgeSpace,
} from "./age-space";
import { isBlockedEitherWay } from "./dm-safety-service";
import { upsertSafetyReport } from "./safety-reports";
import {
  assertTakedownNotPurged,
  removedContentHoldReady,
  upsertAdminTakedown,
} from "./removed-content-hold";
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
  const sameSpace = await viewerSharesAgeSpace(db, userId, stream.hostId);
  const hostOk =
    (await isUserVisibleToViewer(db, userId, stream.hostId)) ||
    ((await isBlockedEitherWay(db, userId, stream.hostId)) && sameSpace);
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
  // One transaction, so the per-reporter lock taken by upsertSafetyReport holds until the
  // filing commits. Outside a transaction the lock would release immediately.
  await db.transaction(async (tx) => {
    const subjectUserId =
      targetType === "live_stream"
        ? await liveStreamSubject(tx, userId, targetId)
        : await reportableTargetSubject(userId, targetType, targetId);
    await upsertSafetyReport(tx, {
      reporterId: userId,
      targetType,
      targetId,
      subjectUserId,
      reason,
    });
  });
  return { success: true };
}

type SafetyQueueItem = {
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
  if (targetType === "story") {
    // A story is its own record. Without this branch the lookup below reads the users table with
    // the story's id, so a takedown could be recorded against an unrelated account, or refused.
    // Photo and video stories can have an empty caption, so fall back to the media type.
    const rows = await db
      .select({ text: stories.text, mediaType: stories.mediaType })
      .from(stories)
      .where(and(eq(stories.id, targetId), isNull(stories.deletedAt)))
      .limit(1);
    if (!rows[0]) return null;
    return clip(rows[0].text.trim() || `[${rows[0].mediaType} story]`);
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
            .where(eq(accountSuspensions.userId, report.subjectUserId))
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

/** Match case -> appeal -> unique hold -> post, never hold -> case. */
async function lockPostTakedownLifecycle(
  tx: CirclesTransaction,
  adminId: number,
  postId: number,
  reason: string,
) {
  await tx.execute(sql`
    select id from circles_app."moderationCases"
    where "postId" = ${postId} or "sourcePostId" = ${postId}
    order by id for update
  `);
  await tx.execute(sql`
    select appeal.id from circles_app."moderationAppeals" appeal
    join circles_app."moderationCases" mod_case on mod_case.id = appeal."caseId"
    where mod_case."postId" = ${postId} or mod_case."sourcePostId" = ${postId}
    order by appeal.id for update of appeal
  `);
  // The upsert arbitrates a missing hold before locking the post. A later
  // refusal rolls it back. Its bounded SET never moves the first hold clock.
  await upsertAdminTakedown(tx, {
    targetType: "post",
    targetId: postId,
    reason: reason.trim(),
    takenDownBy: adminId,
  });
  const ready = await removedContentHoldReady(tx);
  const held = await tx.execute<{ source: string; purged: boolean }>(sql`
    select source, ${ready ? sql`"purgedAt" is not null` : sql`false`} as purged
    from circles_app."contentTakedowns"
    where "targetType" = 'post' and "targetId" = ${postId} for update
  `);
  if (!held.rows[0]) fail("CONFLICT", "Removal changed during review");
  if (held.rows[0]?.purged) {
    fail("CONFLICT", "Permanently purged content cannot be taken down");
  }
  if (held.rows[0]?.source === "author_deleted") {
    fail("FORBIDDEN", "Author-deleted content cannot be taken down");
  }
  const [post] = await tx
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1)
    .for("update");
  if (!post) fail("NOT_FOUND", "Content not found");
}

async function takedownWithTx(
  tx: CirclesTransaction,
  adminId: number,
  targetType: TakedownTargetType,
  targetId: number,
  reason: string,
  reportId: number | null,
) {
  if (targetType === "post") {
    await lockPostTakedownLifecycle(tx, adminId, targetId, reason);
  } else {
    if ((await targetPreview(tx, targetType, targetId)) === null) {
      fail("NOT_FOUND", "Content not found");
    }
    // Other target kinds retain their existing behavior; G10 grants only post.
    await upsertAdminTakedown(tx, {
      targetType,
      targetId,
      reason: reason.trim(),
      takenDownBy: adminId,
    });
  }
  const ended =
    targetType === "live_stream"
      ? await endLiveStreamsInTransaction(tx, [targetId])
      : [];
  await recordAdminAction(tx, {
    adminId,
    action: "takedown",
    targetType,
    targetId,
    reportId,
    note: reason,
  });
  return ended;
}

/** Admission is advisory: lock and re-read source admin authority in the write transaction. */
async function lockSafetyAdmin(tx: CirclesTransaction, adminId: number) {
  const [actor] = await tx
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, adminId))
    .limit(1)
    .for("no key update");
  if (actor?.role !== "admin") {
    fail("FORBIDDEN", "Current platform admin authority is required");
  }
}

async function lockSuspensionTarget(
  tx: CirclesTransaction,
  adminId: number,
  userId: number,
) {
  if (userId === adminId)
    fail("BAD_REQUEST", "You cannot suspend your own account");
  const [target] = await tx
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
    // Conflicts with role changes/deletion, but not an in-flight stream INSERT's
    // FK KEY SHARE while we subsequently wait for that host's lease row.
    .for("no key update");
  if (!target) fail("NOT_FOUND", "Account not found");
  if (target.role === "admin") {
    fail(
      "FORBIDDEN",
      "Admin accounts must be demoted by an operator before suspension",
    );
  }
}

async function suspendWithTx(
  tx: CirclesTransaction,
  adminId: number,
  userId: number,
  reason: string,
  reportId: number | null,
) {
  await lockSuspensionTarget(tx, adminId, userId);
  await tx
    .insert(accountSuspensions)
    .values({ userId, reason: reason.trim(), suspendedBy: adminId })
    .onConflictDoNothing({ target: accountSuspensions.userId });
  const ended = await endLiveStreamsForHostInTransaction(tx, userId);
  await recordAdminAction(tx, {
    adminId,
    action: "suspend",
    targetType: "user",
    targetId: userId,
    reportId,
    note: reason,
  });
  return ended;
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
 * Resolves a report. `takedown` hides normal content DTOs; reference-aware media
 * authorization is unchanged. `suspend` suspends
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
  const { status, ended } = await db.transaction(async (tx) => {
    await lockSafetyAdmin(tx, adminId);
    // Suspension uses actor -> target -> report, like the sealed Admin path.
    // Read the subject without a report lock first, then verify it again under
    // the report lock. Never introduce report -> target against target -> report.
    let suspensionSubject: number | null = null;
    let postTarget: number | null = null;
    if (input.action === "takedown") {
      const [candidate] = await tx
        .select({
          targetType: safetyReports.targetType,
          targetId: safetyReports.targetId,
          reason: safetyReports.reason,
        })
        .from(safetyReports)
        .where(eq(safetyReports.id, input.reportId))
        .limit(1);
      if (!candidate) fail("NOT_FOUND", "Report not found");
      if (candidate.targetType === "post") {
        postTarget = candidate.targetId;
        // Standalone takedown closes reports after lifecycle locks. A report
        // takedown must use the same order, not report -> case/hold/post.
        await lockPostTakedownLifecycle(
          tx,
          adminId,
          postTarget,
          input.note ?? candidate.reason,
        );
      }
    }
    if (input.action === "suspend") {
      const [candidate] = await tx
        .select({ subjectUserId: safetyReports.subjectUserId })
        .from(safetyReports)
        .where(eq(safetyReports.id, input.reportId))
        .limit(1);
      if (!candidate) fail("NOT_FOUND", "Report not found");
      suspensionSubject = candidate.subjectUserId;
      if (suspensionSubject === null)
        fail("NOT_FOUND", "This account no longer exists");
      await lockSuspensionTarget(tx, adminId, suspensionSubject);
    }
    const rows = await tx
      .select()
      .from(safetyReports)
      .where(eq(safetyReports.id, input.reportId))
      .limit(1)
      .for("update");
    const report = rows[0];
    if (!report) fail("NOT_FOUND", "Report not found");
    if (report.status !== "open") {
      fail("CONFLICT", "Report has already been resolved");
    }
    if (
      input.action === "takedown" &&
      ((postTarget !== null &&
        (report.targetType !== "post" || report.targetId !== postTarget)) ||
        (postTarget === null && report.targetType === "post"))
    ) {
      fail("CONFLICT", "Report target changed during review");
    }
    if (
      input.action === "suspend" &&
      report.subjectUserId !== suspensionSubject
    ) {
      fail("CONFLICT", "Report subject changed during review");
    }
    const note = input.note ?? report.reason;
    let endedStreams: EndedStreamNotice[] = [];
    if (input.action === "takedown") {
      if (report.targetType === "user") {
        fail("BAD_REQUEST", "Use suspend for reports about a person");
      }
      endedStreams = await takedownWithTx(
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
      endedStreams = await suspendWithTx(
        tx,
        adminId,
        report.subjectUserId,
        note,
        report.id,
      );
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
    const nextStatus =
      input.action === "dismiss"
        ? ("dismissed" as const)
        : ("actioned" as const);
    await closeReportsOnTarget(
      tx,
      adminId,
      report.targetType,
      report.targetId,
      nextStatus,
      input.note,
    );
    return { status: nextStatus, ended: endedStreams };
  });
  await finalizeEndedStreamsPostCommit(ended);
  return { status };
}

export async function takedownContent(
  adminId: number,
  targetType: TakedownTargetType,
  targetId: number,
  reason: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  const ended = await db.transaction(async (tx) => {
    await lockSafetyAdmin(tx, adminId);
    const endedStreams = await takedownWithTx(
      tx,
      adminId,
      targetType,
      targetId,
      reason,
      null,
    );
    await closeReportsOnTarget(
      tx,
      adminId,
      targetType,
      targetId,
      "actioned",
      reason,
    );
    return endedStreams;
  });
  await finalizeEndedStreamsPostCommit(ended);
  return { success: true };
}

/**
 * Reverses a takedown (for appeals). A taken-down live stream stays ended. Refused once the content
 * was permanently deleted at the end of its 90-day hold.
 */
export async function restoreContent(
  adminId: number,
  targetType: TakedownTargetType,
  targetId: number,
  note?: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    await assertTakedownNotPurged(tx, targetType, targetId);
    await tx.delete(contentTakedowns).where(
      and(
        eq(contentTakedowns.targetType, targetType),
        eq(contentTakedowns.targetId, targetId),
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
  const ended = await db.transaction(async (tx) => {
    await lockSafetyAdmin(tx, adminId);
    const endedStreams = await suspendWithTx(tx, adminId, userId, reason, null);
    await closeReportsOnTarget(tx, adminId, "user", userId, "actioned", reason);
    return endedStreams;
  });
  await finalizeEndedStreamsPostCommit(ended);
  return { success: true };
}

export async function unsuspendAccount(
  adminId: number,
  userId: number,
  note?: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    await lockSafetyAdmin(tx, adminId);
    const [target] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for("no key update");
    if (!target) fail("NOT_FOUND", "Account not found");
    await tx
      .delete(accountSuspensions)
      .where(eq(accountSuspensions.userId, userId));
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
