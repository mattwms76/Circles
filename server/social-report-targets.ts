/**
 * Report-target authorization: who a reporter may report and who is responsible. Split from
 * social-messages.ts; re-exported there and through social-service so existing importers are unchanged.
 */
import { and, eq } from "drizzle-orm";
import {
  comments,
  conversationParticipants,
  conversations,
  messages,
} from "../drizzle/schema";
import { isTakenDown, isUserVisibleToViewer } from "./age-space";
import { isBlockedEitherWay } from "./dm-safety-service";
import { apiError } from "./api-error";
import { assertPostAccess } from "./social-posts";
import { requireDb, type Database } from "./social-core";
import { assertConversationAccess } from "./social-messages";

/**
 * Checks the reporter may see what they are reporting and returns who is responsible for it.
 * Hidden or missing targets are NOT_FOUND. People can report someone they have blocked (or who
 * blocked them), and a participant can report a message in their own conversation even after
 * the other person blocked them, so blocking never gets in the way of reporting.
 */
export async function reportableTargetSubject(
  userId: number,
  targetType: "post" | "comment" | "message" | "user",
  targetId: number,
): Promise<number> {
  const db = await requireDb();
  if (targetType === "post") {
    const { post } = await assertPostAccess(db, userId, targetId);
    return post.authorId;
  }
  if (targetType === "comment") {
    const rows = await db
      .select({ postId: comments.postId, authorId: comments.authorId })
      .from(comments)
      .where(eq(comments.id, targetId))
      .limit(1);
    const comment = rows[0];
    if (!comment || (await isTakenDown(db, "comment", targetId))) {
      apiError("NOT_FOUND", "Comment not found");
    }
    await assertPostAccess(db, userId, comment.postId);
    await assertReportableUser(
      db,
      userId,
      comment.authorId,
      "Comment not found",
    );
    return comment.authorId;
  }
  if (targetType === "message") {
    const rows = await db
      .select({
        conversationId: messages.conversationId,
        authorId: messages.authorId,
        kind: conversations.kind,
      })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(eq(messages.id, targetId))
      .limit(1);
    const message = rows[0];
    if (!message || (await isTakenDown(db, "message", targetId))) {
      apiError("NOT_FOUND", "Message not found");
    }
    if (message.kind === "direct") {
      const participant = await db
        .select({ userId: conversationParticipants.userId })
        .from(conversationParticipants)
        .where(
          and(
            eq(conversationParticipants.conversationId, message.conversationId),
            eq(conversationParticipants.userId, userId),
          ),
        )
        .limit(1);
      if (!participant[0]) apiError("NOT_FOUND", "Message not found");
    } else {
      await assertConversationAccess(db, userId, message.conversationId);
      await assertReportableUser(
        db,
        userId,
        message.authorId,
        "Message not found",
      );
    }
    return message.authorId;
  }
  await assertReportableUser(db, userId, targetId, "Profile not found");
  return targetId;
}

async function assertReportableUser(
  db: Database,
  userId: number,
  targetUserId: number,
  message: string,
): Promise<void> {
  if (userId === targetUserId)
    apiError("BAD_REQUEST", "You cannot report yourself");
  if (await isUserVisibleToViewer(db, userId, targetUserId)) return;
  if (await isBlockedEitherWay(db, userId, targetUserId)) return;
  apiError("NOT_FOUND", message);
}
