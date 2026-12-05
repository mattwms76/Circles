import { and, eq } from "drizzle-orm";
import { apiError } from "./api-error";
import { comments, conversations, messages, posts } from "../drizzle/schema";
import { contentTakedowns } from "../drizzle/safety-schema";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { isTakenDown } from "./age-space";
import type { ModerationContentOutcome } from "../shared/moderation";
import type { Post } from "../shared/social";
import {
  assertTakedownNotPurged,
  insertTakedownIfAbsent,
} from "./removed-content-hold";
import {
  canModerateCircle,
  lockCircleAccessForProtectedMutation,
  requireDb,
} from "./social-core";

type Db = CirclesDatabase | CirclesTransaction;

type RemovalReason =
  "author_deleted" | "moderator_removed" | "circle_moderation";

/**
 * The caller has already authorized the retained case. Only an existing ordinary-content
 * read can establish availability. A confirmed null hides all reasons; operational failure
 * yields unknown, never a fabricated permanent deletion or restoration promise.
 */
export async function readAppealContentOutcome(
  read: () => Promise<Post | null>,
): Promise<{ post: Post | null; contentOutcome: ModerationContentOutcome }> {
  try {
    const post = await read();
    return { post, contentOutcome: post ? "restored" : "unavailable" };
  } catch {
    return { post: null, contentOutcome: "unknown" };
  }
}

/**
 * Soft delete. The row stays in the database as evidence (for reports, appeals and lawful
 * requests) and a takedown record hides it on every read path, for everyone including its author.
 * It is held for REMOVED_CONTENT_HOLD_DAYS; a removed post is then permanently deleted
 * (server/removed-content-purge.ts).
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
  // The hold clock (REMOVED_CONTENT_HOLD_DAYS) starts now; an existing removal keeps its own.
  await insertTakedownIfAbsent(db, {
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason,
    source: input.reason,
    takenDownBy: input.removedBy,
  });
}

/**
 * Undoes a circle-moderation removal (an overturned appeal). Only a record whose source is still
 * circle moderation is lifted: an admin takedown that took over the record stays. Refused once
 * the post was permanently deleted at the end of its hold.
 */
export async function restoreCircleModerationRemoval(
  db: Db,
  postId: number,
): Promise<void> {
  await assertTakedownNotPurged(db, "post", postId);
  await db
    .delete(contentTakedowns)
    .where(
      and(
        eq(contentTakedowns.targetType, "post"),
        eq(contentTakedowns.targetId, postId),
        eq(contentTakedowns.source, "circle_moderation"),
      ),
    );
}

/**
 * An author may delete their own comment. A moderator or owner of the circle the post belongs to
 * may remove any comment on it only while still in the circle's age space.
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
      apiError("NOT_FOUND", "Comment not found");
    }
    const isAuthor = comment.authorId === userId;
    if (!isAuthor) {
      if (comment.circleId === null) apiError("NOT_FOUND", "Comment not found");
      // Match membership mutations: lock the circle, check the current space, then re-read role.
      const { role } = await lockCircleAccessForProtectedMutation(
        tx,
        userId,
        comment.circleId,
      );
      if (!canModerateCircle(role)) apiError("NOT_FOUND", "Comment not found");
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
 * circle may remove messages in that circle's chat only while still in its age space.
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
      apiError("NOT_FOUND", "Message not found");
    }
    const isAuthor = message.authorId === userId;
    if (!isAuthor) {
      if (message.kind !== "circle" || message.circleId === null)
        apiError("NOT_FOUND", "Message not found");
      const { role } = await lockCircleAccessForProtectedMutation(
        tx,
        userId,
        message.circleId,
      );
      if (!canModerateCircle(role)) apiError("NOT_FOUND", "Message not found");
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
