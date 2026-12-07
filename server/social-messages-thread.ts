/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, desc, eq, ilike, inArray, lt } from "drizzle-orm";

import {
  comments,
  conversationParticipants,
  conversations,
  memberships,
  messages,
} from "../drizzle/schema";
import {
  MESSAGE_PAGE_DEFAULT_LIMIT,
  MESSAGE_PAGE_MAX_LIMIT,
} from "../shared/message-pagination";
import type { Message } from "../shared/social";
import {
  isTakenDown,
  isUserVisibleToViewer,
  notTakenDownSql,
  viewerCanSeeUserSql,
  viewerSharesAgeSpace,
} from "./age-space";
import { apiError } from "./api-error";
import {
  assertMessageRateLimit,
  filterNotifiableRecipients,
  isBlockedEitherWay,
} from "./dm-safety-service";
import { notifyUserPush, pushNotificationBody } from "./push-notifications";
import { mutedUserIds } from "./conversation-mutes";
import { loadMessageExtras, saveMessageReply } from "./message-extras";
import { publishRealtime } from "./realtime-bus";
import type { Database, SocialTransaction } from "./social-core";
import {
  APPROVED_ROLES,
  assertMediaOwnership,
  displayProfileWithDb,
  ensureProfileWithDb,
  escapeSearchLikePattern,
  requireDb,
  toIso,
} from "./social-core";
import {
  advanceMessageReadWatermark,
  hasMessageContent,
  isValidClientMessageId,
  messageReadForViewer,
  messageSeenByCount,
  type MessagePageOptions,
} from "./social-message-rules";
import { assertPostAccess, claimMediaOwnership } from "./social-posts";

import {
  assertConversationAccess,
  assertDirectMessageConsent,
  lockConversationForMessageMutation,
} from "./social-messages-access";

export async function listMessages(
  userId: number,
  conversationId: number,
  options: MessagePageOptions = {},
): Promise<Message[]> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const conversation = await assertConversationAccess(
      tx,
      userId,
      conversationId,
      { lockCircleForProtectedMutation: true },
    );
    const pageLimit = Math.min(
      Math.max(Math.floor(options.limit ?? MESSAGE_PAGE_DEFAULT_LIMIT), 1),
      MESSAGE_PAGE_MAX_LIMIT,
    );
    const participantRows = await tx
      .select({ lastReadMessageId: conversationParticipants.lastReadMessageId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);
    const allParticipants = await tx
      .select({
        userId: conversationParticipants.userId,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
      })
      .from(conversationParticipants)
      .where(eq(conversationParticipants.conversationId, conversationId));
    const activeCircleMemberIds = new Set<number>();
    if (conversation.kind === "circle" && conversation.circleId) {
      const activeMembers = await tx
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(
          and(
            eq(memberships.circleId, conversation.circleId),
            inArray(memberships.role, ["owner", "moderator", "member"]),
          ),
        );
      activeMembers.forEach((member) =>
        activeCircleMemberIds.add(member.userId),
      );
    }
    const viewerLastReadMessageId = participantRows[0]?.lastReadMessageId ?? 0;
    const rows = await tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          options.cursor ? lt(messages.id, options.cursor) : undefined,
          viewerCanSeeUserSql(userId, messages.authorId),
          notTakenDownSql("message", messages.id),
        ),
      )
      .orderBy(desc(messages.id))
      .limit(pageLimit);
    // The database reads newest-first so the exclusive ID cursor is efficient. Existing callers
    // and renderers receive an ascending page, with ID resolving tied database timestamps.
    rows.reverse();
    return shapeMessages(tx, rows, {
      viewerId: userId,
      kind: conversation.kind,
      viewerLastReadMessageId,
      participants: allParticipants.map((participant) => ({
        ...participant,
        approved:
          conversation.kind === "direct" ||
          activeCircleMemberIds.has(participant.userId),
      })),
    });
  });
}

type MessageRow = typeof messages.$inferSelect;

/** Turns message rows into the DTO a viewer sees: authors, receipts, quoted replies, reactions. */
async function shapeMessages(
  tx: Database | SocialTransaction,
  rows: MessageRow[],
  ctx: {
    viewerId: number;
    kind: "direct" | "circle";
    viewerLastReadMessageId: number;
    participants: {
      userId: number;
      lastReadMessageId: number;
      approved: boolean;
    }[];
  },
): Promise<Message[]> {
  // One profile lookup per distinct author rather than one per message.
  const authorIds = [...new Set(rows.map((row) => row.authorId))];
  const authors = new Map(
    await Promise.all(
      authorIds.map(
        async (authorId) =>
          [
            authorId,
            await displayProfileWithDb(tx, authorId, ctx.viewerId),
          ] as const,
      ),
    ),
  );
  const extras = await loadMessageExtras(
    tx,
    ctx.viewerId,
    rows.map((row) => row.id),
  );
  return rows.map((row) => {
    const seenBy = messageSeenByCount({
      authorId: row.authorId,
      viewerId: ctx.viewerId,
      kind: ctx.kind,
      messageId: row.id,
      participants: ctx.participants,
    });
    return {
      id: row.id,
      conversationId: row.conversationId,
      author: authors.get(row.authorId)!,
      text: row.text,
      media: row.media,
      createdAt: toIso(row.createdAt),
      read: messageReadForViewer({
        authorId: row.authorId,
        viewerId: ctx.viewerId,
        kind: ctx.kind,
        messageId: row.id,
        viewerLastReadMessageId: ctx.viewerLastReadMessageId,
        participants: ctx.participants,
      }),
      ...(seenBy === undefined ? {} : { seenBy }),
      ...(extras.replies.has(row.id)
        ? { replyTo: extras.replies.get(row.id) }
        : {}),
      ...(extras.reactions.has(row.id)
        ? { reactions: extras.reactions.get(row.id) }
        : {}),
    };
  });
}

/** Messages in one conversation whose text contains `query`, newest first. */
export async function searchMessages(
  userId: number,
  conversationId: number,
  query: string,
  limit = 30,
): Promise<Message[]> {
  const needle = query.trim();
  if (!needle) return [];
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const conversation = await assertConversationAccess(
      tx,
      userId,
      conversationId,
      { lockCircleForProtectedMutation: true },
    );
    const participants = await tx
      .select({
        userId: conversationParticipants.userId,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
      })
      .from(conversationParticipants)
      .where(eq(conversationParticipants.conversationId, conversationId));
    const viewerLastReadMessageId =
      participants.find((participant) => participant.userId === userId)
        ?.lastReadMessageId ?? 0;
    const rows = await tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          ilike(messages.text, `%${escapeSearchLikePattern(needle)}%`),
          viewerCanSeeUserSql(userId, messages.authorId),
          notTakenDownSql("message", messages.id),
        ),
      )
      .orderBy(desc(messages.id))
      .limit(Math.min(Math.max(Math.floor(limit), 1), 50));
    return shapeMessages(tx, rows, {
      viewerId: userId,
      kind: conversation.kind,
      viewerLastReadMessageId,
      participants: participants.map((participant) => ({
        ...participant,
        approved: true,
      })),
    });
  });
}

export async function sendMessage(
  userId: number,
  conversationId: number,
  input: {
    text: string;
    media?: string;
    clientMessageId?: string;
    replyToMessageId?: number;
  },
): Promise<Message> {
  const text = input.text.trim();
  const media = input.media?.trim() || undefined;
  const clientMessageId = input.clientMessageId?.trim() || undefined;
  if (!hasMessageContent(text, media))
    apiError("BAD_REQUEST", "A message needs text or media");
  if (clientMessageId && !isValidClientMessageId(clientMessageId)) {
    apiError("BAD_REQUEST", "Invalid client message ID");
  }
  const db = await requireDb();
  const { row, createdNew } = await db.transaction(async (tx) => {
    await lockConversationForMessageMutation(tx, conversationId);
    await assertConversationAccess(tx, userId, conversationId, {
      ensureCircleParticipant: true,
      lockCircleForProtectedMutation: true,
    });
    await assertDirectMessageConsent(tx, userId, conversationId);
    if (clientMessageId) {
      const existing = await tx
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.authorId, userId),
            eq(messages.clientMessageId, clientMessageId),
          ),
        )
        .limit(1);
      if (existing[0]) {
        if (
          existing[0].text !== text ||
          existing[0].media !== (media ?? null)
        ) {
          apiError(
            "CONFLICT",
            "A client message ID cannot be reused with different content",
          );
        }
        return { row: existing[0], createdNew: false };
      }
    }
    // The attachment check and ownership claim live with message insertion. A failed insert
    // cannot consume an upload, and a nonce retry rejects changed payload before new media work.
    // A retried message (same client id) returned above; only new messages count.
    await assertMessageRateLimit(tx, userId);
    const upload = await assertMediaOwnership(tx, userId, media);
    const created = await tx
      .insert(messages)
      .values({
        conversationId,
        authorId: userId,
        text,
        media: media ?? null,
        clientMessageId: clientMessageId ?? null,
      })
      .returning();
    const message = created[0];
    if (!message) apiError("INTERNAL_SERVER_ERROR", "Unable to send message");
    await claimMediaOwnership(tx, upload);
    if (input.replyToMessageId) {
      await saveMessageReply(tx, {
        viewerId: userId,
        conversationId,
        messageId: message.id,
        replyToId: input.replyToMessageId,
      });
    }
    // Keep message allocation and list recency in the same transaction and conversation lock.
    await tx
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));
    return { row: message, createdNew: true };
  });
  if (createdNew) {
    // Realtime first (instant for connected clients), push for the rest. Both are
    // best-effort enhancements; the message is already durably stored.
    // Recipients must be people who can still read the conversation. Circle-chat
    // participant rows persist after a member is removed or leaves (membership
    // removal deletes only the memberships row), so circle-conversation
    // recipients are resolved from current approved memberships instead of
    // participant rows; message text would otherwise leak to ex-members on
    // their lock screen. Direct conversations still use their participant rows.
    const conversationRows = await db
      .select({ circleId: conversations.circleId })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    const circleId = conversationRows[0]?.circleId ?? null;
    const others = circleId
      ? await db
          .select({ userId: conversationParticipants.userId })
          .from(conversationParticipants)
          .innerJoin(
            memberships,
            and(
              eq(memberships.userId, conversationParticipants.userId),
              eq(memberships.circleId, circleId),
              inArray(memberships.role, APPROVED_ROLES),
            ),
          )
          .where(eq(conversationParticipants.conversationId, conversationId))
      : await db
          .select({ userId: conversationParticipants.userId })
          .from(conversationParticipants)
          .where(eq(conversationParticipants.conversationId, conversationId));
    // Nobody is notified who has muted the sender, blocked them, or is in the other age space.
    const notifiable = new Set(
      await filterNotifiableRecipients(
        db,
        userId,
        others.map((other) => other.userId).filter((id) => id !== userId),
      ),
    );
    const muted = await mutedUserIds(
      db,
      conversationId,
      others.map((other) => other.userId),
    );
    for (const other of others) {
      if (other.userId === userId || !notifiable.has(other.userId)) continue;
      publishRealtime(other.userId, {
        type: "message",
        conversationId,
        messageId: row.id,
      });
      if (muted.has(other.userId)) continue;
      void notifyUserPush(other.userId, {
        title: "New message",
        body: pushNotificationBody(text),
        data: { kind: "message", conversationId: String(conversationId) },
      });
    }
  }
  return {
    id: row.id,
    conversationId,
    author: await ensureProfileWithDb(db, userId),
    text: row.text,
    media: row.media,
    createdAt: toIso(row.createdAt),
    // The existing response contract has no per-recipient receipt in this mutation result.
    read: false,
  };
}

export async function markConversationRead(
  userId: number,
  conversationId: number,
  throughMessageId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    await lockConversationForMessageMutation(tx, conversationId);
    await assertConversationAccess(tx, userId, conversationId, {
      ensureCircleParticipant: true,
      lockCircleForProtectedMutation: true,
    });
    const delivered = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.id, throughMessageId),
        ),
      )
      .limit(1);
    if (!delivered[0]) {
      apiError(
        "BAD_REQUEST",
        "Delivered message does not belong to this conversation",
      );
    }

    const existing = await tx
      .select({
        id: conversationParticipants.id,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
      })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);
    const now = new Date();
    const nextMessageId = advanceMessageReadWatermark(
      existing[0]?.lastReadMessageId,
      throughMessageId,
    );
    if (existing[0]) {
      if (nextMessageId > existing[0].lastReadMessageId) {
        await tx
          .update(conversationParticipants)
          .set({
            lastReadMessageId: nextMessageId,
            lastReadAt: now,
            updatedAt: now,
          })
          .where(eq(conversationParticipants.id, existing[0].id));
      }
    } else {
      await tx.insert(conversationParticipants).values({
        conversationId,
        userId,
        lastReadMessageId: nextMessageId,
        lastReadAt: now,
      });
    }
  });
  return { success: true };
}

/**
 * Checks the reporter may see what they are reporting and returns who is responsible for it.
 * Hidden or missing targets are NOT_FOUND. People can report someone they have blocked (or who
 * blocked them), and a participant can report a message in their own conversation even after
 * the other person blocked them, so blocking never gets in the way of reporting.
 */
export async function reportableTargetSubject(
  userId: number,
  targetType: "post" | "comment" | "message" | "user" | "story",
  targetId: number,
): Promise<number> {
  const db = await requireDb();
  if (targetType === "story") {
    // A viewer may report only a story they could see. Visibility is the same rule that governs
    // reading it, so a report cannot reach a story the reporter has no access to.
    const { storyReportSubject } = await import("./stories-service");
    return storyReportSubject(db, userId, targetId);
  }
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
  if (
    (await isBlockedEitherWay(db, userId, targetUserId)) &&
    (await viewerSharesAgeSpace(db, userId, targetUserId))
  ) {
    return;
  }
  apiError("NOT_FOUND", message);
}

/**
 * Broadcasts "is composing" to the other participants of a conversation. Ephemeral by design: it
 * is published on the realtime bus, never stored, and carries no draft text. Access is checked
 * the same way a send is, so typing cannot be used to probe a conversation you cannot read.
 */
const TYPING_TTL_MS = 6_000;

export async function broadcastTyping(
  userId: number,
  conversationId: number,
): Promise<{ typing: true }> {
  const db = await requireDb();
  // Typing must not reveal that a conversation exists to anyone who cannot read it.
  await assertConversationAccess(db, userId, conversationId, {
    ensureCircleParticipant: true,
  });
  const others = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(eq(conversationParticipants.conversationId, conversationId));
  // A participant row outlives a member leaving or being removed from a circle, so for circle
  // conversations only current members can be told someone is typing.
  const [conversation] = await db
    .select({ circleId: conversations.circleId })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);
  const currentMembers = conversation?.circleId
    ? new Set(
        (
          await db
            .select({ userId: memberships.userId })
            .from(memberships)
            .where(eq(memberships.circleId, conversation.circleId))
        ).map((row) => row.userId),
      )
    : null;
  // Only participants who could actually receive the message are told about it.
  const recipients = others
    .map((other) => other.userId)
    .filter((id) => id !== userId)
    .filter((id) => currentMembers === null || currentMembers.has(id));
  const notifiable = new Set(
    await filterNotifiableRecipients(db, userId, recipients),
  );
  const expiresAt = Date.now() + TYPING_TTL_MS;
  for (const recipient of recipients) {
    if (!notifiable.has(recipient)) continue;
    publishRealtime(recipient, {
      type: "typing",
      conversationId,
      userId,
      expiresAt,
    });
  }
  return { typing: true as const };
}
