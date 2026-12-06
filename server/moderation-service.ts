import { toIso } from "./social-core";
import { apiError } from "./api-error";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import {
  moderationActions,
  moderationAppeals,
  moderationCases,
} from "../drizzle/moderation-schema";
import { circles, memberships, profiles } from "../drizzle/schema";
import { assertCircleInViewerSpace } from "./age-space";
import {
  MODERATION_APPEAL_NOTE_MAX,
  MODERATION_APPEAL_REASON_MAX,
  MODERATION_HISTORY_MAX,
  MODERATION_NOTE_MAX,
  MODERATION_PAGE_DEFAULT,
  MODERATION_PAGE_MAX,
  moderationNote,
  moderationTextLength,
  type ModerationAction,
  type ModerationAppeal,
  type ModerationAppealDecisionInput,
  type ModerationAppealInput,
  type ModerationCase,
  type ModerationDecision,
  type ModerationDetail,
  type ModerationFilter,
  type ModerationPage,
  type ModerationResolution,
  type ModerationStatus,
} from "../shared/moderation";
import { type CirclesTransaction } from "./db";
import { requireDb } from "./require-db";
import {
  deleteCirclePostForModeration,
  getModerationPostTarget,
} from "./social-service";
import {
  recordModerationAppealDecidedActivity,
  recordModerationAppealReceivedActivity,
  recordModerationRemovalActivity,
} from "./activity-events";
import { publishRealtime } from "./realtime-bus";
import { notifyUserPush } from "./push-notifications";
import { restoreCircleModerationRemoval } from "./content-removal";
import {
  APPEAL_WINDOW_CLOSED_MESSAGE,
  loadTakedownHold,
  publicHold,
  removedContentHoldReady,
} from "./removed-content-hold";
import {
  deriveReportReviewFlag,
  readCurrentOpenReportCounts,
  readCurrentReportReviewThreshold,
  type ReportReviewFlag,
} from "./report-review-threshold";

/** The post a case is about. "postId" is cleared when the post is purged; sourcePostId stays. */
function casePostId(row: { postId: number | null; sourcePostId: number }) {
  return row.postId ?? row.sourcePostId;
}

type ModerationListInput = {
  circleId: number;
  viewerScope: number;
  filter: ModerationFilter;
  cursor?: { id: number };
  limit?: number;
};
type ModerationDetailInput = {
  circleId: number;
  viewerScope: number;
  caseId: number;
};
type ModerationCaseRow = typeof moderationCases.$inferSelect;

function requireId(value: unknown, field: string): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 2_147_483_647
  ) {
    apiError("BAD_REQUEST", `Invalid ${field}`);
  }
  return value;
}

/** An optional/client scope never selects the viewer; it only rejects stale account work. */
export function assertViewerScope(
  viewerId: number,
  viewerScope: unknown,
): void {
  if (viewerScope !== viewerId) {
    apiError("CONFLICT", "Account changed. Please try again.");
  }
}

/** Lock the exact parent before inspecting a case/post, matching social revocation authority. */
async function lockModeratorCircle(
  tx: CirclesTransaction,
  viewerId: number,
  circleId: number,
): Promise<void> {
  const circlesRows = await tx
    .select({ id: circles.id, space: circles.space })
    .from(circles)
    .where(eq(circles.id, circleId))
    .limit(1)
    .for("update");
  if (!circlesRows[0]) apiError("NOT_FOUND", "Circle not found");
  // A moderator who has moved to the other age space keeps no authority over this circle.
  await assertCircleInViewerSpace(tx, viewerId, circlesRows[0]);

  const roleRows = await tx
    .select({ role: memberships.role })
    .from(memberships)
    .where(
      and(eq(memberships.circleId, circleId), eq(memberships.userId, viewerId)),
    )
    .limit(1);
  const role = roleRows[0]?.role;
  if (role !== "owner" && role !== "moderator") {
    apiError(
      "FORBIDDEN",
      "Only a current circle owner or moderator may review reports",
    );
  }
}

function mapCase(row: ModerationCaseRow, viewerId: number): ModerationCase {
  const status = row.status as ModerationStatus;
  const selfReview = row.subjectUserId === viewerId;
  const resolved = status !== "open";
  return {
    id: row.id,
    circleId: row.circleId,
    postId: row.postId,
    status,
    reportCount: row.reportCount,
    createdAt: toIso(row.createdAt),
    lastReportedAt: toIso(row.lastReportedAt),
    resolvedAt: row.resolvedAt ? toIso(row.resolvedAt) : null,
    canResolve: !selfReview && !resolved,
    // Self-review wins even for an old matching retry: no current author may infer/retry a decision.
    blockedReason: selfReview ? "self_review" : resolved ? "resolved" : null,
  };
}

function normalizeList(input: ModerationListInput): {
  circleId: number;
  limit: number;
  cursorId?: number;
  filter: ModerationFilter;
} {
  const circleId = requireId(input?.circleId, "circle identifier");
  if (input?.filter !== "open" && input?.filter !== "resolved") {
    apiError("BAD_REQUEST", "Invalid moderation filter");
  }
  const limit = input.limit ?? MODERATION_PAGE_DEFAULT;
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MODERATION_PAGE_MAX
  ) {
    apiError("BAD_REQUEST", "Invalid moderation page size");
  }
  const cursorId = input.cursor
    ? requireId(input.cursor.id, "moderation cursor")
    : undefined;
  return {
    circleId,
    limit,
    ...(cursorId ? { cursorId } : {}),
    filter: input.filter,
  };
}

function normalizeDetail(input: ModerationDetailInput): {
  circleId: number;
  caseId: number;
} {
  return {
    circleId: requireId(input?.circleId, "circle identifier"),
    caseId: requireId(input?.caseId, "moderation case identifier"),
  };
}

function normalizeResolution(input: ModerationResolution): {
  circleId: number;
  caseId: number;
  decision: ModerationDecision;
  note: string;
} {
  const { circleId, caseId } = normalizeDetail(input);
  if (input?.decision !== "keep" && input?.decision !== "remove") {
    apiError("BAD_REQUEST", "Invalid moderation decision");
  }
  if (typeof input.note !== "string") {
    apiError("BAD_REQUEST", "Resolution note must be plain text");
  }
  const note = moderationNote(input.note);
  if (moderationTextLength(note) > MODERATION_NOTE_MAX) {
    apiError("BAD_REQUEST", "Resolution note is too long");
  }
  return { circleId, caseId, decision: input.decision, note };
}

/** Read-only prioritization. Existing case status/count/history are never rewritten. */
async function reviewFlags(
  tx: CirclesTransaction,
  cases: readonly ModerationCaseRow[],
): Promise<Map<number, ReportReviewFlag>> {
  const threshold = await readCurrentReportReviewThreshold(tx);
  const counts = await readCurrentOpenReportCounts(tx, cases);
  return new Map(
    cases.map((row) => [
      row.id,
      deriveReportReviewFlag(
        row.status,
        counts.get(row.sourcePostId) ?? null,
        threshold,
      ),
    ]),
  );
}

async function caseForCircleOrNotFound(
  tx: CirclesTransaction,
  circleId: number,
  caseId: number,
  lock = false,
): Promise<ModerationCaseRow> {
  const query = tx
    .select()
    .from(moderationCases)
    .where(
      and(
        eq(moderationCases.circleId, circleId),
        eq(moderationCases.id, caseId),
      ),
    )
    .limit(1);
  const rows = lock ? await query.for("update") : await query;
  if (!rows[0]) apiError("NOT_FOUND", "Moderation case not found");
  return rows[0];
}

/** A moderator-only queue; every call starts by checking the live, exact circle membership. */
export async function listModerationCases(
  viewerId: number,
  input: ModerationListInput,
): Promise<ModerationPage> {
  assertViewerScope(viewerId, input?.viewerScope);
  const normalized = normalizeList(input);
  const db = await requireDb();
  return db.transaction(async (tx) => {
    await lockModeratorCircle(tx, viewerId, normalized.circleId);
    const clauses = [eq(moderationCases.circleId, normalized.circleId)];
    if (normalized.filter === "open") {
      clauses.push(eq(moderationCases.status, "open"));
    } else {
      clauses.push(inArray(moderationCases.status, ["kept", "removed"]));
    }
    if (normalized.cursorId !== undefined) {
      clauses.push(lt(moderationCases.id, normalized.cursorId));
    }
    const rows = await tx
      .select()
      .from(moderationCases)
      .where(and(...clauses))
      .orderBy(desc(moderationCases.id))
      .limit(normalized.limit + 1);
    const pageRows = rows.slice(0, normalized.limit);
    const last = pageRows[pageRows.length - 1];
    const flags = await reviewFlags(tx, pageRows);
    return {
      circleId: normalized.circleId,
      viewerScope: viewerId,
      items: pageRows.map((row) => ({
        ...mapCase(row, viewerId),
        ...flags.get(row.id),
      })),
      nextCursor:
        rows.length > normalized.limit && last ? { id: last.id } : null,
    };
  });
}

/** Detail maps only a still-current scoped post and never contains reporter identity. */
export async function getModerationCaseDetail(
  viewerId: number,
  input: ModerationDetailInput,
): Promise<ModerationDetail> {
  assertViewerScope(viewerId, input?.viewerScope);
  const normalized = normalizeDetail(input);
  const db = await requireDb();
  return db.transaction(async (tx) => {
    await lockModeratorCircle(tx, viewerId, normalized.circleId);
    const row = await caseForCircleOrNotFound(
      tx,
      normalized.circleId,
      normalized.caseId,
    );
    const flags = await reviewFlags(tx, [row]);
    const actionRows = await tx
      .select({
        id: moderationActions.id,
        decision: moderationActions.decision,
        note: moderationActions.note,
        reviewerId: moderationActions.reviewerId,
        reviewerName: profiles.name,
        createdAt: moderationActions.createdAt,
      })
      .from(moderationActions)
      .leftJoin(profiles, eq(profiles.userId, moderationActions.reviewerId))
      .where(eq(moderationActions.caseId, row.id))
      .orderBy(desc(moderationActions.id))
      .limit(MODERATION_HISTORY_MAX);
    const post =
      row.postId === null
        ? null
        : await getModerationPostTarget(tx, viewerId, row.postId, row.circleId);
    const appealRows = await tx
      .select()
      .from(moderationAppeals)
      .where(eq(moderationAppeals.caseId, row.id))
      .limit(1);
    // Moderators see how long a removed post is held before it is permanently deleted.
    const hold =
      row.status === "removed"
        ? publicHold(await loadTakedownHold(tx, "post", casePostId(row)))
        : null;
    const history: ModerationAction[] = actionRows.map((action) => ({
      id: action.id,
      decision: action.decision as ModerationDecision,
      note: action.note,
      reviewer:
        action.reviewerId === null
          ? null
          : {
              id: action.reviewerId,
              // Deliberately never fall back to users.name (OAuth/private identity).
              name: Array.from(action.reviewerName?.trim() || "Circles member")
                .slice(0, 140)
                .join(""),
            },
      createdAt: toIso(action.createdAt),
    }));
    return {
      circleId: normalized.circleId,
      viewerScope: viewerId,
      item: { ...mapCase(row, viewerId), ...flags.get(row.id) },
      post,
      reasons: [...row.reasons],
      history,
      appeal: appealRows[0] ? mapAppeal(appealRows[0]) : null,
      hold,
    };
  });
}

/**
 * Applies one immutable desired decision. Exact retries converge; a different decision or note
 * is rejected rather than silently rewriting the previous final action.
 */
export async function resolveModerationCase(
  viewerId: number,
  input: ModerationResolution,
): Promise<{ success: true }> {
  assertViewerScope(viewerId, input?.viewerScope);
  const normalized = normalizeResolution(input);
  const db = await requireDb();
  let removedSubjectId: number | null = null;
  await db.transaction(async (tx) => {
    await lockModeratorCircle(tx, viewerId, normalized.circleId);
    const row = await caseForCircleOrNotFound(
      tx,
      normalized.circleId,
      normalized.caseId,
      true,
    );
    // This is intentionally before action lookup so matching retries remain denied to the subject.
    if (row.subjectUserId === viewerId) {
      apiError("FORBIDDEN", "You cannot resolve reports about your own post");
    }

    const existingActions = await tx
      .select({
        decision: moderationActions.decision,
        note: moderationActions.note,
      })
      .from(moderationActions)
      .where(eq(moderationActions.caseId, row.id))
      .limit(1);
    const existing = existingActions[0];
    const expectedStatus: ModerationStatus =
      normalized.decision === "keep" ? "kept" : "removed";
    if (existing || row.status !== "open") {
      if (
        existing &&
        row.status === expectedStatus &&
        existing.decision === normalized.decision &&
        existing.note === normalized.note
      ) {
        return;
      }
      apiError(
        "CONFLICT",
        "This moderation case already has a different final decision",
      );
    }

    if (normalized.decision === "remove" && row.postId !== null) {
      // This helper uses the current social deletion operation inside this transaction and returns
      // false for a missing/foreign target. The case may still safely receive a final disposition.
      await deleteCirclePostForModeration(
        tx,
        viewerId,
        normalized.circleId,
        row.postId,
      );
    }

    const resolvedAt = new Date();
    await tx.insert(moderationActions).values({
      caseId: row.id,
      reviewerId: viewerId,
      decision: normalized.decision,
      note: normalized.note,
      createdAt: resolvedAt,
    });
    await tx
      .update(moderationCases)
      .set({ status: expectedStatus, resolvedAt })
      .where(
        and(
          eq(moderationCases.id, row.id),
          eq(moderationCases.circleId, normalized.circleId),
        ),
      );
    if (normalized.decision === "remove" && row.subjectUserId !== null) {
      removedSubjectId = row.subjectUserId;
      // The author is told their post was removed (never who reported it or the
      // moderator note), which is also their route into the appeal flow.
      await recordModerationRemovalActivity(tx, {
        recipientId: row.subjectUserId,
        actorId: viewerId,
        caseId: row.id,
        circleId: normalized.circleId,
      });
    }
  });
  if (removedSubjectId !== null) {
    publishRealtime(removedSubjectId, { type: "activity" });
    void notifyUserPush(removedSubjectId, {
      title: "Post removed",
      body: "A moderator removed your post. Open Updates to appeal.",
      data: { kind: "moderation_post_removed" },
    });
  }
  return { success: true };
}

type ModerationAppealRow = typeof moderationAppeals.$inferSelect;

function mapAppeal(row: ModerationAppealRow): ModerationAppeal {
  return {
    id: row.id,
    caseId: row.caseId,
    status: row.status,
    reason: row.reason,
    createdAt: toIso(row.createdAt),
    decidedAt: row.decidedAt ? toIso(row.decidedAt) : null,
    decisionNote: row.decisionNote,
  };
}

function appealText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") {
    apiError("BAD_REQUEST", `${field} must be plain text`);
  }
  const text = moderationNote(value);
  if (moderationTextLength(text) > max) {
    apiError("BAD_REQUEST", `${field} is too long`);
  }
  return text;
}

function normalizeAppeal(input: ModerationAppealInput): {
  circleId: number;
  caseId: number;
  reason: string;
} {
  const { circleId, caseId } = normalizeDetail(input);
  const reason = appealText(
    input?.reason,
    "Appeal reason",
    MODERATION_APPEAL_REASON_MAX,
  );
  if (!reason) apiError("BAD_REQUEST", "Appeal reason is required");
  return { circleId, caseId, reason };
}

function normalizeAppealDecision(input: ModerationAppealDecisionInput): {
  circleId: number;
  caseId: number;
  decision: "uphold" | "overturn";
  note: string;
} {
  const { circleId, caseId } = normalizeDetail(input);
  if (input?.decision !== "uphold" && input?.decision !== "overturn") {
    apiError("BAD_REQUEST", "Invalid appeal decision");
  }
  const note = appealText(
    input?.note ?? "",
    "Appeal decision note",
    MODERATION_APPEAL_NOTE_MAX,
  );
  return { circleId, caseId, decision: input.decision, note };
}

async function appealForCase(
  tx: CirclesTransaction,
  caseId: number,
  lock = false,
): Promise<ModerationAppealRow | undefined> {
  const query = tx
    .select()
    .from(moderationAppeals)
    .where(eq(moderationAppeals.caseId, caseId))
    .limit(1);
  const rows = lock ? await query.for("update") : await query;
  return rows[0];
}

/**
 * The removed post's author may bring exactly one appeal, while the post is held (before its
 * "purgeAfter", REMOVED_CONTENT_HOLD_DAYS after removal). An overturn restores the post; a pending
 * appeal keeps the post held past its deadline until it is decided.
 */
export async function submitModerationAppeal(
  viewerId: number,
  input: ModerationAppealInput,
): Promise<ModerationAppeal> {
  assertViewerScope(viewerId, input?.viewerScope);
  const normalized = normalizeAppeal(input);
  const db = await requireDb();
  return db.transaction(async (tx) => {
    await removedContentHoldReady(tx);
    const row = await caseForCircleOrNotFound(
      tx,
      normalized.circleId,
      normalized.caseId,
      true,
    );
    if (row.subjectUserId !== viewerId) {
      apiError(
        "FORBIDDEN",
        "Only the removed post's author can appeal this case",
      );
    }
    if (row.status !== "removed") {
      apiError("CONFLICT", "Only a removed post can be appealed");
    }
    const existing = await appealForCase(tx, row.id);
    if (existing) {
      if (existing.reason === normalized.reason) return mapAppeal(existing);
      apiError(
        "CONFLICT",
        "This case already has an appeal; it cannot be replaced",
      );
    }
    // Appeals are accepted only while the post is held and before its hold ends. The takedown
    // row is locked so a purge of this post cannot run between this check and the insert.
    const hold = await loadTakedownHold(tx, "post", casePostId(row), {
      lock: true,
    });
    if (hold.ready && !hold.hold?.appealOpen) {
      apiError("CONFLICT", APPEAL_WINDOW_CLOSED_MESSAGE);
    }
    const inserted = await tx
      .insert(moderationAppeals)
      .values({ caseId: row.id, authorId: viewerId, reason: normalized.reason })
      .returning();
    if (!inserted[0]) {
      apiError("INTERNAL_SERVER_ERROR", "Unable to record the appeal");
    }
    await recordModerationAppealReceivedActivity(tx, {
      actorId: viewerId,
      caseId: row.id,
      circleId: normalized.circleId,
    });
    return mapAppeal(inserted[0]);
  });
}

/**
 * A current owner/moderator who is not the author decides the appeal. Exact retries
 * converge; a different outcome or note is rejected rather than rewriting history.
 * With no eligible reviewer the appeal stays pending, mirroring the v1 case rule.
 */
export async function decideModerationAppeal(
  viewerId: number,
  input: ModerationAppealDecisionInput,
): Promise<{ success: true }> {
  assertViewerScope(viewerId, input?.viewerScope);
  const normalized = normalizeAppealDecision(input);
  const db = await requireDb();
  let decidedAuthorId: number | null = null;
  let decidedOutcome: "upheld" | "overturned" | null = null;
  await db.transaction(async (tx) => {
    await removedContentHoldReady(tx);
    await lockModeratorCircle(tx, viewerId, normalized.circleId);
    const row = await caseForCircleOrNotFound(
      tx,
      normalized.circleId,
      normalized.caseId,
      true,
    );
    if (row.subjectUserId === viewerId) {
      apiError("FORBIDDEN", "You cannot decide an appeal about your own post");
    }
    const appeal = await appealForCase(tx, row.id, true);
    if (!appeal) apiError("NOT_FOUND", "Moderation appeal not found");
    const expectedStatus =
      normalized.decision === "uphold" ? "upheld" : "overturned";
    if (appeal.status !== "pending") {
      if (
        appeal.status === expectedStatus &&
        (appeal.decisionNote ?? "") === normalized.note
      ) {
        return;
      }
      apiError(
        "CONFLICT",
        "This appeal already has a different final decision",
      );
    }
    await tx
      .update(moderationAppeals)
      .set({
        status: expectedStatus,
        decidedById: viewerId,
        decidedAt: new Date(),
        decisionNote: normalized.note || null,
      })
      .where(eq(moderationAppeals.id, appeal.id));
    decidedAuthorId = appeal.authorId;
    decidedOutcome = expectedStatus;
    if (expectedStatus === "overturned") {
      if (row.postId !== null) {
        // The removal was a soft delete, so overturning it brings the post back.
        await restoreCircleModerationRemoval(tx, row.postId);
      }
      // The case must stop claiming the content is removed. Without this the queue kept listing
      // an overturned decision under "removed", so a moderator reviewing the case saw a state the
      // post was no longer in.
      await tx
        .update(moderationCases)
        .set({ status: "kept", resolvedAt: new Date() })
        .where(eq(moderationCases.id, row.id));
    }
    if (appeal.authorId !== null) {
      await recordModerationAppealDecidedActivity(tx, {
        recipientId: appeal.authorId,
        actorId: viewerId,
        caseId: row.id,
        circleId: normalized.circleId,
      });
    }
  });
  if (decidedAuthorId !== null && decidedOutcome !== null) {
    publishRealtime(decidedAuthorId, { type: "activity" });
    void notifyUserPush(decidedAuthorId, {
      title: "Appeal decided",
      body:
        decidedOutcome === "upheld"
          ? "Your appeal was reviewed and the removal stands."
          : "Your appeal was reviewed and the removal was overturned.",
      data: { kind: "moderation_appeal_decided" },
    });
  }
  return { success: true };
}

export const moderationInternals = {
  assertViewerScope,
  normalizeList,
  normalizeResolution,
  normalizeAppeal,
  normalizeAppealDecision,
};
