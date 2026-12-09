import { and, eq, inArray } from "drizzle-orm";
import {
  activityCirclePreferences,
  activityItems,
  activityPreferences,
} from "../drizzle/activity-schema";
import { memberships, users } from "../drizzle/schema";
import type { CirclesTransaction } from "./db";
import { filterNotifiableRecipients } from "./dm-safety-service";

const APPROVED_ROLES = ["owner", "moderator", "member"] as const;

type CommentActivitySource = {
  recipientId: number;
  actorId: number;
  sourceId: number;
  postId: number;
  circleId: number | null;
};

type MembershipApprovalActivitySource = {
  recipientId: number;
  actorId: number;
  sourceId: number;
  circleId: number;
};

type ModerationActivitySource = {
  recipientId: number;
  actorId: number;
  caseId: number;
  circleId: number;
};

/**
 * Moderation outcomes are account-safety notices, not social notifications: they deliberately
 * bypass the comment/membership category toggles and per-circle mutes, because a member must
 * always learn that their post was removed (and how an appeal ended). The unique
 * (recipient, kind, source) key keeps retries idempotent; `sourceId` is the moderation case.
 */
async function recordModerationActivity(
  tx: CirclesTransaction,
  kind:
    | "moderation_post_removed"
    | "moderation_appeal_received"
    | "moderation_appeal_decided",
  source: ModerationActivitySource,
): Promise<void> {
  if (source.recipientId === source.actorId) return;
  if (!(await lockActivityRecipient(tx, source.recipientId))) return;
  await tx
    .insert(activityItems)
    .values({
      recipientId: source.recipientId,
      actorId: source.actorId,
      kind,
      sourceId: source.caseId,
      circleId: source.circleId,
      postId: null,
    })
    .onConflictDoNothing({
      target: [
        activityItems.recipientId,
        activityItems.kind,
        activityItems.sourceId,
      ],
    });
}

/** Called in the resolution transaction when a moderator removes the subject's post. */
export async function recordModerationRemovalActivity(
  tx: CirclesTransaction,
  source: ModerationActivitySource,
): Promise<void> {
  await recordModerationActivity(tx, "moderation_post_removed", source);
}

/** Called in the appeal-decision transaction so the author learns the outcome. */
export async function recordModerationAppealDecidedActivity(
  tx: CirclesTransaction,
  source: ModerationActivitySource,
): Promise<void> {
  await recordModerationActivity(tx, "moderation_appeal_decided", source);
}

/** Notifies every current owner/moderator of the circle except the appealing author. */
export async function recordModerationAppealReceivedActivity(
  tx: CirclesTransaction,
  source: { actorId: number; caseId: number; circleId: number },
): Promise<void> {
  const reviewerRows = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.circleId, source.circleId),
        inArray(memberships.role, ["owner", "moderator"]),
      ),
    );
  for (const reviewer of reviewerRows) {
    await recordModerationActivity(tx, "moderation_appeal_received", {
      recipientId: reviewer.userId,
      actorId: source.actorId,
      caseId: source.caseId,
      circleId: source.circleId,
    });
  }
}

/**
 * Activity preference writers take this same lock. It makes the eligibility read and
 * insertion atomic with a recipient's desired-state update without inventing a row.
 * NO KEY UPDATE serializes writers but permits author/recipient FK KEY SHARE locks.
 * UPDATE would deadlock reciprocal comments after each insert locks its own author.
 */
export async function lockActivityRecipient(
  tx: CirclesTransaction,
  recipientId: number,
): Promise<boolean> {
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, recipientId))
    .limit(1)
    .for("no key update");
  return rows.length === 1;
}

async function categoryEnabled(
  tx: CirclesTransaction,
  recipientId: number,
  category: "commentsEnabled" | "membershipApprovalsEnabled",
): Promise<boolean> {
  const rows = await tx
    .select({ enabled: activityPreferences[category] })
    .from(activityPreferences)
    .where(eq(activityPreferences.recipientId, recipientId))
    .limit(1);
  // Absence deliberately means the schema's documented global defaults; no event reads create state.
  return rows[0]?.enabled ?? true;
}

async function isMutedForCircle(
  tx: CirclesTransaction,
  recipientId: number,
  circleId: number | null,
): Promise<boolean> {
  if (circleId === null) return false;
  const rows = await tx
    .select({ muted: activityCirclePreferences.muted })
    .from(activityCirclePreferences)
    .where(
      and(
        eq(activityCirclePreferences.recipientId, recipientId),
        eq(activityCirclePreferences.circleId, circleId),
      ),
    )
    .limit(1);
  return rows[0]?.muted ?? false;
}

async function isCurrentApprovedMember(
  tx: CirclesTransaction,
  recipientId: number,
  circleId: number,
): Promise<boolean> {
  const rows = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.userId, recipientId),
        eq(memberships.circleId, circleId),
        inArray(memberships.role, APPROVED_ROLES),
      ),
    )
    .limit(1);
  return rows.length === 1;
}

/** Called only after the source comment was actually inserted in the caller's transaction. */
export async function recordCommentActivity(
  tx: CirclesTransaction,
  source: CommentActivitySource,
): Promise<boolean> {
  if (source.recipientId === source.actorId) return false;
  if (!(await lockActivityRecipient(tx, source.recipientId))) return false;
  if (!(await categoryEnabled(tx, source.recipientId, "commentsEnabled")))
    return false;
  if (source.circleId !== null) {
    // Public-circle activity is still recipient-member-only; public visibility is not inbox authority.
    if (
      !(await isCurrentApprovedMember(tx, source.recipientId, source.circleId))
    )
      return false;
    if (await isMutedForCircle(tx, source.recipientId, source.circleId))
      return false;
  }
  // Someone who muted (or cannot see) the commenter hears nothing about their comments.
  const notifiable = await filterNotifiableRecipients(tx, source.actorId, [
    source.recipientId,
  ]);
  if (!notifiable.includes(source.recipientId)) return false;
  const inserted = await tx
    .insert(activityItems)
    .values({
      recipientId: source.recipientId,
      actorId: source.actorId,
      kind: "comment_on_your_post",
      sourceId: source.sourceId,
      circleId: source.circleId,
      postId: source.postId,
    })
    .onConflictDoNothing({
      target: [
        activityItems.recipientId,
        activityItems.kind,
        activityItems.sourceId,
      ],
    })
    .returning({ id: activityItems.id });
  return inserted.length === 1;
}

/** Called only after a pending membership row was durably transitioned to `member`. */
export async function recordMembershipApprovalActivity(
  tx: CirclesTransaction,
  source: MembershipApprovalActivitySource,
): Promise<boolean> {
  if (source.recipientId === source.actorId) return false;
  if (!(await lockActivityRecipient(tx, source.recipientId))) return false;
  if (
    !(await categoryEnabled(
      tx,
      source.recipientId,
      "membershipApprovalsEnabled",
    ))
  )
    return false;
  if (await isMutedForCircle(tx, source.recipientId, source.circleId))
    return false;
  const notifiable = await filterNotifiableRecipients(tx, source.actorId, [
    source.recipientId,
  ]);
  if (!notifiable.includes(source.recipientId)) return false;
  const inserted = await tx
    .insert(activityItems)
    .values({
      recipientId: source.recipientId,
      actorId: source.actorId,
      kind: "membership_approved",
      sourceId: source.sourceId,
      circleId: source.circleId,
      postId: null,
    })
    .onConflictDoNothing({
      target: [
        activityItems.recipientId,
        activityItems.kind,
        activityItems.sourceId,
      ],
    })
    .returning({ id: activityItems.id });
  return inserted.length === 1;
}

/**
 * One row per owner or moderator when a private-circle join creates a pending membership.
 * Circle mutes, the membership preference, person mutes, blocks and age space all apply.
 * `sourceId` is the new membership row, so a retry of the same request does not notify twice.
 */
export async function recordMembershipRequestActivity(
  tx: CirclesTransaction,
  source: { actorId: number; sourceId: number; circleId: number },
): Promise<number[]> {
  const reviewerRows = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.circleId, source.circleId),
        inArray(memberships.role, ["owner", "moderator"]),
      ),
    );
  const reviewerIds = reviewerRows
    .map((row) => row.userId)
    .filter((userId) => userId !== source.actorId);
  const notifiable = await filterNotifiableRecipients(
    tx,
    source.actorId,
    reviewerIds,
  );
  const notified: number[] = [];
  for (const recipientId of notifiable) {
    if (!(await lockActivityRecipient(tx, recipientId))) continue;
    if (!(await categoryEnabled(tx, recipientId, "membershipApprovalsEnabled")))
      continue;
    if (await isMutedForCircle(tx, recipientId, source.circleId)) continue;
    const inserted = await tx
      .insert(activityItems)
      .values({
        recipientId,
        actorId: source.actorId,
        kind: "membership_requested",
        sourceId: source.sourceId,
        circleId: source.circleId,
        postId: null,
      })
      .onConflictDoNothing({
        target: [
          activityItems.recipientId,
          activityItems.kind,
          activityItems.sourceId,
        ],
      })
      .returning({ id: activityItems.id });
    if (inserted.length === 1) notified.push(recipientId);
  }
  return notified;
}

/**
 * Recipient inbox row for a new first-contact message request. `sourceId` is the request row
 * so a retry of the same pair does not notify twice. Person mutes/blocks/age space apply via
 * the caller's notifiable filter; preferences deliberately do not mute DM safety notices.
 */
export async function recordMessageRequestActivity(
  tx: CirclesTransaction,
  source: { recipientId: number; actorId: number; requestId: number },
): Promise<boolean> {
  if (source.recipientId === source.actorId) return false;
  if (!(await lockActivityRecipient(tx, source.recipientId))) return false;
  const notifiable = await filterNotifiableRecipients(tx, source.actorId, [
    source.recipientId,
  ]);
  if (!notifiable.includes(source.recipientId)) return false;
  const inserted = await tx
    .insert(activityItems)
    .values({
      recipientId: source.recipientId,
      actorId: source.actorId,
      kind: "message_request",
      sourceId: source.requestId,
      circleId: null,
      postId: null,
    })
    .onConflictDoNothing({
      target: [
        activityItems.recipientId,
        activityItems.kind,
        activityItems.sourceId,
      ],
    })
    .returning({ id: activityItems.id });
  return inserted.length === 1;
}

/**
 * Sender inbox row once the recipient accepts. `sourceId` is the opened conversation so the
 * Updates detail can navigate straight into the thread.
 */
export async function recordMessageRequestAcceptedActivity(
  tx: CirclesTransaction,
  source: {
    recipientId: number;
    actorId: number;
    conversationId: number;
  },
): Promise<boolean> {
  if (source.recipientId === source.actorId) return false;
  if (!(await lockActivityRecipient(tx, source.recipientId))) return false;
  const notifiable = await filterNotifiableRecipients(tx, source.actorId, [
    source.recipientId,
  ]);
  if (!notifiable.includes(source.recipientId)) return false;
  const inserted = await tx
    .insert(activityItems)
    .values({
      recipientId: source.recipientId,
      actorId: source.actorId,
      kind: "message_request_accepted",
      sourceId: source.conversationId,
      circleId: null,
      postId: null,
    })
    .onConflictDoNothing({
      target: [
        activityItems.recipientId,
        activityItems.kind,
        activityItems.sourceId,
      ],
    })
    .returning({ id: activityItems.id });
  return inserted.length === 1;
}
