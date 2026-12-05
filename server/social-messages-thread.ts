/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, desc, eq, lt } from "drizzle-orm";

import {
  comments,
  conversationParticipants,
  conversations,
  messages,
} from "../drizzle/schema";
import {
  MESSAGE_PAGE_DEFAULT_LIMIT,
  MESSAGE_PAGE_MAX_LIMIT,
} from "../shared/message-pagination";
import type { Message } from "../shared/social";
import {
  TYPING_TTL_MS,
  TYPING_THROTTLE_MS,
  type WriteResult,
} from "../shared/write-operations";
import {
  assertNewSocialWriteAccess,
  bestEffort,
  insertWriteReceipt,
  lockWriteOperation,
  lookupWriteReceipt,
  receiptFor,
  writePayloadHash,
} from "./social-write-receipts";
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
  isBlockedEitherWay,
} from "./dm-safety-service";
import { notifyUserPush, pushNotificationBody } from "./push-notifications";
import { publishRealtime } from "./realtime-bus";
import type { Database } from "./social-core";
import {
  assertMediaOwnership,
  displayProfileWithDb,
  ensureProfileWithDb,
  requireDb,
  toIso,
} from "./social-core";
import {
  advanceMessageReadWatermark,
  hasMessageContent,
  isValidClientMessageId,
  messageReadForViewer,
  type MessagePageOptions,
} from "./social-message-rules";
import { assertPostAccess, claimMediaOwnership } from "./social-posts";

import {
  conversationReadParticipants,
  notifiableConversationRecipients,
} from "./social-message-recipients";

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
    const allParticipants = await conversationReadParticipants(
      tx,
      conversationId,
      conversation.kind === "circle" ? conversation.circleId : null,
    );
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
    // One profile lookup per distinct author rather than one per message.
    const authorIds = [...new Set(rows.map((row) => row.authorId))];
    const authors = new Map(
      await Promise.all(
        authorIds.map(
          async (authorId) =>
            [
              authorId,
              await displayProfileWithDb(tx, authorId, userId),
            ] as const,
        ),
      ),
    );
    return Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        conversationId: row.conversationId,
        author: authors.get(row.authorId)!,
        text: row.text,
        media: row.media,
        createdAt: toIso(row.createdAt),
        read: messageReadForViewer({
          authorId: row.authorId,
          viewerId: userId,
          kind: conversation.kind,
          messageId: row.id,
          viewerLastReadMessageId,
          participants: allParticipants,
        }),
      })),
    );
  });
}

export async function sendMessageOperation(
  userId: number,
  conversationId: number,
  input: { text: string; media?: string; clientMessageId?: string },
): Promise<WriteResult<Message>> {
  const text = input.text.trim();
  const media = input.media?.trim() || undefined;
  const clientMessageId = input.clientMessageId?.trim() || undefined;
  if (text.length > 10_000) apiError("BAD_REQUEST", "Message text is too long");
  if (!hasMessageContent(text, media))
    apiError("BAD_REQUEST", "A message needs text or media");
  if (clientMessageId && !isValidClientMessageId(clientMessageId)) {
    apiError("BAD_REQUEST", "Invalid client message ID");
  }
  const db = await requireDb();
  const payloadHash = writePayloadHash(
    "message",
    userId,
    conversationId,
    text,
    media,
  );
  const outcome = await db.transaction(async (tx) => {
    if (clientMessageId) {
      await lockWriteOperation(tx, userId, "message", clientMessageId);
      const receipt = await lookupWriteReceipt(
        tx,
        userId,
        "message",
        clientMessageId,
        payloadHash,
      );
      if (receipt)
        return { receipt, row: null, createdNew: false, author: undefined };
    }
    if (clientMessageId) {
      const existing = await tx
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.authorId, userId),
            eq(messages.clientMessageId, clientMessageId),
          ),
        )
        .limit(2);
      if (existing[0]) {
        if (
          existing.length !== 1 ||
          existing[0].conversationId !== conversationId ||
          existing[0].text !== text ||
          existing[0].media !== (media ?? null)
        ) {
          apiError(
            "CONFLICT",
            "A client message ID cannot be reused with different content",
          );
        }
        await insertWriteReceipt(
          tx,
          userId,
          "message",
          clientMessageId,
          payloadHash,
          conversationId,
          existing[0].id,
        );
        return {
          receipt: receiptFor(
            "message",
            clientMessageId,
            existing[0].id,
            await isTakenDown(tx, "message", existing[0].id),
          ),
          row: null,
          createdNew: false,
          author: undefined,
        };
      }
    }
    await assertNewSocialWriteAccess(tx, userId);
    await lockConversationForMessageMutation(tx, conversationId);
    await assertConversationAccess(tx, userId, conversationId, {
      ensureCircleParticipant: true,
      lockCircleForProtectedMutation: true,
    });
    await assertDirectMessageConsent(tx, userId, conversationId);
    const author = await ensureProfileWithDb(tx, userId);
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
    // Keep message allocation and list recency in the same transaction and conversation lock.
    await tx
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));
    if (clientMessageId)
      await insertWriteReceipt(
        tx,
        userId,
        "message",
        clientMessageId,
        payloadHash,
        conversationId,
        message.id,
      );
    return {
      receipt: receiptFor("message", clientMessageId ?? "legacy", message.id),
      row: message,
      createdNew: true,
      author,
    };
  });
  const { row, createdNew, author, receipt } = outcome;
  await bestEffort(async () => {
    if (createdNew && row) {
      // Realtime first (instant for connected clients), push for the rest. Both are
      // best-effort enhancements; the message is already durably stored.
      // Recipients must be people who can still read the conversation. Circle-chat
      // participant rows persist after a member is removed or leaves (membership
      // removal deletes only the memberships row), so circle-conversation
      // recipients are resolved from current approved memberships instead of
      // participant rows; message text would otherwise leak to ex-members on
      // their lock screen. Direct conversations still use their participant rows.
      const recipients = await notifiableConversationRecipients(
        db,
        userId,
        conversationId,
      );
      for (const recipient of recipients) {
        publishRealtime(recipient, {
          type: "message",
          conversationId,
          messageId: row.id,
        });
        void bestEffort(() =>
          notifyUserPush(recipient, {
            title: "New message",
            body: pushNotificationBody(text),
            data: { kind: "message", conversationId: String(conversationId) },
          }),
        );
      }
    }
  });
  return {
    receipt,
    ...(row && author
      ? {
          content: {
            id: row.id,
            conversationId,
            author,
            text: row.text,
            media: row.media,
            createdAt: toIso(row.createdAt),
            read: false,
          },
        }
      : {}),
  };
}

/** Compatibility route; receipt-first producers use sendMessageOperation. */
export async function sendMessage(
  userId: number,
  conversationId: number,
  input: { text: string; media?: string; clientMessageId?: string },
): Promise<Message> {
  const result = await sendMessageOperation(userId, conversationId, input);
  if (result.content) return result.content;
  if (result.receipt.entityId !== null) {
    // Current authority remains separate from receipt settlement. No retry payload projection.
    const content = await bestEffort(async () => {
      const db = await requireDb();
      return db.transaction(async (tx) => {
        await assertNewSocialWriteAccess(tx, userId);
        await assertConversationAccess(tx, userId, conversationId, {
          lockCircleForProtectedMutation: true,
        });
        const [row] = await tx
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.id, result.receipt.entityId!),
              eq(messages.conversationId, conversationId),
              viewerCanSeeUserSql(userId, messages.authorId),
              notTakenDownSql("message", messages.id),
            ),
          )
          .limit(1);
        if (!row) return undefined;
        return {
          id: row.id,
          conversationId,
          author: await displayProfileWithDb(tx, row.authorId, userId),
          text: row.text,
          media: row.media,
          createdAt: toIso(row.createdAt),
          read: false,
        };
      });
    });
    if (content) return content;
  }
  apiError(
    "CONFLICT",
    "The original message is settled; reconcile its receipt before editing",
  );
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
          viewerCanSeeUserSql(userId, messages.authorId),
          notTakenDownSql("message", messages.id),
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
const typingLastSent = new Map<string, number>();
const MAX_TYPING_ACTORS = 2048;

export async function broadcastTyping(
  userId: number,
  conversationId: number,
): Promise<{ typing: true }> {
  const db = await requireDb();
  // Actor and parent authority is serialized using the same locks as an ordinary message.
  const recipients = await db.transaction(async (tx) => {
    await assertNewSocialWriteAccess(tx, userId);
    await lockConversationForMessageMutation(tx, conversationId);
    await assertConversationAccess(tx, userId, conversationId, {
      ensureCircleParticipant: true,
      lockCircleForProtectedMutation: true,
    });
    await assertDirectMessageConsent(tx, userId, conversationId);
    const throttleKey = `${userId}:${conversationId}`;
    const now = Date.now();
    if (now - (typingLastSent.get(throttleKey) ?? 0) < TYPING_THROTTLE_MS)
      return [];
    for (const [key, at] of typingLastSent)
      if (now - at >= TYPING_TTL_MS) typingLastSent.delete(key);
    if (typingLastSent.size >= MAX_TYPING_ACTORS)
      typingLastSent.delete(typingLastSent.keys().next().value!);
    const recipients = await notifiableConversationRecipients(
      tx,
      userId,
      conversationId,
    );
    typingLastSent.set(throttleKey, now);
    return recipients;
  });
  const expiresAt = Date.now() + TYPING_TTL_MS;
  for (const recipient of recipients)
    publishRealtime(recipient, {
      type: "typing",
      conversationId,
      userId,
      expiresAt,
    });
  return { typing: true as const };
}
