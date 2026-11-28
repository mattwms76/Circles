import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { comments, conversations, messages, posts } from "../drizzle/schema";
import { contentTakedowns } from "../drizzle/safety-schema";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { isTakenDown } from "./age-space";
import {
  canModerateCircle,
  membershipRoleWithDb,
  requireDb,
} from "./social-core";

type Db = CirclesDatabase | CirclesTransaction;

export type RemovalReason =
  "author_deleted" | "moderator_removed" | "circle_moderation";

/**
 * Soft delete. The row stays in the database as evidence (for reports, appeals and lawful
 * requests) and a takedown record hides it on every read path, for everyone including its author.
 * Idempotent: removing something already removed changes nothing.
 */
export async function softDeleteContent(
  db: Db,
  input: {
    targetType: "post" | "comment" | "message";
    targetId: number;
    removedBy: number;
    reason: RemovalReason;
  },
): Promise<void> {
  await db
    .insert(contentTakedowns)
    .values({
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      source: input.reason,
      takenDownBy: input.removedBy,
    })
    // Already removed: nothing changes. Removed once and later restored: the same record is
    // back in force under the new reason.
    .onConflictDoUpdate({
      target: [contentTakedowns.targetType, contentTakedowns.targetId],
      set: {
        reason: input.reason,
        source: input.reason,
        takenDownBy: input.removedBy,
        createdAt: new Date(),
        liftedAt: null,
        liftedBy: null,
      },
      setWhere: isNotNull(contentTakedowns.liftedAt),
    });
}

/**
 * Undoes a circle-moderation removal (an overturned appeal). Only a record whose source is still
 * circle moderation is lifted: an admin takedown that took over the record stays.
 */
export async function restoreCircleModerationRemoval(
  db: Db,
  postId: number,
  restoredBy: number | null = null,
): Promise<void> {
  // Lifted, not erased: the removal stays on record (the runtime role cannot delete it).
  await db
    .update(contentTakedowns)
    .set({ liftedAt: new Date(), liftedBy: restoredBy })
    .where(
      and(
        eq(contentTakedowns.targetType, "post"),
        eq(contentTakedowns.targetId, postId),
        eq(contentTakedowns.source, "circle_moderation"),
        isNull(contentTakedowns.liftedAt),
      ),
    );
}

function notFound(message: string): never {
  throw new TRPCError({ code: "NOT_FOUND", message });
}

/**
 * An author may delete their own comment. A moderator or owner of the circle the post belongs to
 * may remove any comment on it.
 */
export async function deleteComment(
  userId: number,
  commentId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        authorId: comments.authorId,
        circleId: posts.circleId,
      })
      .from(comments)
      .innerJoin(posts, eq(posts.id, comments.postId))
      .where(eq(comments.id, commentId))
      .limit(1);
    const comment = rows[0];
    if (!comment || (await isTakenDown(tx, "comment", commentId))) {
      notFound("Comment not found");
    }
    const isAuthor = comment.authorId === userId;
    let byModerator = false;
    if (!isAuthor) {
      const role = comment.circleId
        ? await membershipRoleWithDb(tx, userId, comment.circleId)
        : null;
      byModerator = canModerateCircle(role);
      if (!byModerator) notFound("Comment not found");
    }
    await softDeleteContent(tx, {
      targetType: "comment",
      targetId: commentId,
      removedBy: userId,
      reason: isAuthor ? "author_deleted" : "moderator_removed",
    });
  });
  return { success: true };
}

/**
 * An author may delete their own message (direct or circle chat). A moderator or owner of a
 * circle may remove messages in that circle's chat.
 */
export async function deleteMessage(
  userId: number,
  messageId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        authorId: messages.authorId,
        kind: conversations.kind,
        circleId: conversations.circleId,
      })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(eq(messages.id, messageId))
      .limit(1);
    const message = rows[0];
    if (!message || (await isTakenDown(tx, "message", messageId))) {
      notFound("Message not found");
    }
    const isAuthor = message.authorId === userId;
    if (!isAuthor) {
      const role =
        message.kind === "circle" && message.circleId
          ? await membershipRoleWithDb(tx, userId, message.circleId)
          : null;
      if (!canModerateCircle(role)) notFound("Message not found");
    }
    await softDeleteContent(tx, {
      targetType: "message",
      targetId: messageId,
      removedBy: userId,
      reason: isAuthor ? "author_deleted" : "moderator_removed",
    });
  });
  return { success: true };
}
