/**
 * Replies and emoji reactions for chat messages (migration 0069). Entry points probe for the
 * tables first and behave as if no message has a reply or reaction until they exist, like post
 * descriptions (0068).
 */
import { and, eq, inArray, sql } from "drizzle-orm";

import {
  messageReactions,
  messageReplies,
} from "../drizzle/message-extras-schema";
import { messages } from "../drizzle/schema";
import {
  isMessageReactionEmoji,
  MESSAGE_REPLY_EXCERPT_LENGTH,
} from "../shared/message-reactions";
import type {
  MessageReactionSummary,
  MessageReplyPreview,
} from "../shared/social";
import { notTakenDownSql, viewerCanSeeUserSql } from "./age-space";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { filterNotifiableRecipients } from "./dm-safety-service";
import { publishRealtime } from "./realtime-bus";
import { requireDb } from "./require-db";
import { displayProfileWithDb } from "./social-core";
import { realtimeRecipientIds } from "./social-message-rules";
import {
  assertConversationAccess,
  conversationRealtimeAudience,
} from "./social-messages-access";

type ExtrasDatabase = CirclesDatabase | CirclesTransaction;

const MISSING_SCHEMA_RECHECK_MS = 60_000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

export function resetMessageExtrasSchemaProbe(): void {
  readyProbe = null;
}

export async function messageExtrasReady(db: ExtrasDatabase): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select (pg_catalog.to_regclass('circles_app."messageReplies"') is not null
      and pg_catalog.to_regclass('circles_app."messageReactions"') is not null) as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

export function replyExcerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MESSAGE_REPLY_EXCERPT_LENGTH
    ? `${flat.slice(0, MESSAGE_REPLY_EXCERPT_LENGTH - 1)}…`
    : flat;
}

/** Groups raw (messageId, userId, emoji) rows into per-message summaries from one viewer's side. */
export function summarizeReactions(
  rows: { messageId: number; userId: number; emoji: string }[],
  viewerId: number,
): Map<number, MessageReactionSummary[]> {
  const byMessage = new Map<number, Map<string, MessageReactionSummary>>();
  for (const row of rows) {
    const perEmoji = byMessage.get(row.messageId) ?? new Map();
    const entry = perEmoji.get(row.emoji) ?? {
      emoji: row.emoji,
      count: 0,
      mine: false,
    };
    entry.count += 1;
    if (row.userId === viewerId) entry.mine = true;
    perEmoji.set(row.emoji, entry);
    byMessage.set(row.messageId, perEmoji);
  }
  const result = new Map<number, MessageReactionSummary[]>();
  for (const [messageId, perEmoji] of byMessage) {
    result.set(
      messageId,
      [...perEmoji.values()].sort(
        (a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji),
      ),
    );
  }
  return result;
}

/** Reply previews and reactions for a page of messages, keyed by message id. */
export async function loadMessageExtras(
  db: ExtrasDatabase,
  viewerId: number,
  messageIds: number[],
): Promise<{
  replies: Map<number, MessageReplyPreview>;
  reactions: Map<number, MessageReactionSummary[]>;
}> {
  const replies = new Map<number, MessageReplyPreview>();
  if (!messageIds.length || !(await messageExtrasReady(db))) {
    return { replies, reactions: new Map() };
  }
  const links = await db
    .select({
      messageId: messageReplies.messageId,
      replyToId: messageReplies.replyToId,
    })
    .from(messageReplies)
    .where(inArray(messageReplies.messageId, messageIds));
  if (links.length) {
    const targets = await db
      .select({
        id: messages.id,
        authorId: messages.authorId,
        text: messages.text,
        media: messages.media,
      })
      .from(messages)
      .where(
        and(
          inArray(messages.id, [...new Set(links.map((l) => l.replyToId))]),
          viewerCanSeeUserSql(viewerId, messages.authorId),
          notTakenDownSql("message", messages.id),
        ),
      );
    const targetById = new Map(targets.map((target) => [target.id, target]));
    const names = new Map<number, string>();
    for (const authorId of new Set(targets.map((target) => target.authorId))) {
      const profile = await displayProfileWithDb(db, authorId, viewerId);
      names.set(authorId, profile.name);
    }
    for (const link of links) {
      const target = targetById.get(link.replyToId);
      if (!target) continue;
      replies.set(link.messageId, {
        id: target.id,
        authorName: names.get(target.authorId) ?? "",
        text: replyExcerpt(target.text),
        hasMedia: !!target.media,
      });
    }
  }
  const reactionRows = await db
    .select({
      messageId: messageReactions.messageId,
      userId: messageReactions.userId,
      emoji: messageReactions.emoji,
    })
    .from(messageReactions)
    .where(inArray(messageReactions.messageId, messageIds));
  return { replies, reactions: summarizeReactions(reactionRows, viewerId) };
}

/**
 * Records that a new message answers `replyToId`. The quoted message has to be in the same
 * conversation and visible to the sender; anything else is rejected, never silently dropped.
 * Returns false (and stores nothing) when migration 0069 is not applied.
 */
export async function saveMessageReply(
  tx: CirclesTransaction,
  input: {
    viewerId: number;
    conversationId: number;
    messageId: number;
    replyToId: number;
  },
): Promise<boolean> {
  const target = await tx
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.id, input.replyToId),
        eq(messages.conversationId, input.conversationId),
        viewerCanSeeUserSql(input.viewerId, messages.authorId),
        notTakenDownSql("message", messages.id),
      ),
    )
    .limit(1);
  if (!target[0]) apiError("NOT_FOUND", "That message is no longer available");
  if (!(await messageExtrasReady(tx))) return false;
  await tx
    .insert(messageReplies)
    .values({ messageId: input.messageId, replyToId: input.replyToId })
    .onConflictDoNothing();
  return true;
}

/**
 * Sets, changes or (with `emoji: null`) clears the caller's reaction to a message, then nudges
 * the other participants' open threads. Realtime carries routing metadata only.
 */
export async function setMessageReaction(
  userId: number,
  input: { conversationId: number; messageId: number; emoji: string | null },
): Promise<{ reactions: MessageReactionSummary[] }> {
  if (input.emoji !== null && !isMessageReactionEmoji(input.emoji)) {
    apiError("BAD_REQUEST", "That reaction is not available");
  }
  const db = await requireDb();
  const result = await db.transaction(async (tx) => {
    await assertConversationAccess(tx, userId, input.conversationId);
    if (!(await messageExtrasReady(tx))) {
      apiError(
        "PRECONDITION_FAILED",
        "Message reactions are not available yet",
      );
    }
    const target = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.id, input.messageId),
          eq(messages.conversationId, input.conversationId),
          viewerCanSeeUserSql(userId, messages.authorId),
          notTakenDownSql("message", messages.id),
        ),
      )
      .limit(1);
    if (!target[0])
      apiError("NOT_FOUND", "That message is no longer available");
    if (input.emoji === null) {
      await tx
        .delete(messageReactions)
        .where(
          and(
            eq(messageReactions.messageId, input.messageId),
            eq(messageReactions.userId, userId),
          ),
        );
    } else {
      await tx
        .insert(messageReactions)
        .values({
          messageId: input.messageId,
          userId,
          emoji: input.emoji,
        })
        .onConflictDoUpdate({
          target: [messageReactions.messageId, messageReactions.userId],
          set: { emoji: input.emoji, createdAt: new Date() },
        });
    }
    const rows = await tx
      .select({
        messageId: messageReactions.messageId,
        userId: messageReactions.userId,
        emoji: messageReactions.emoji,
      })
      .from(messageReactions)
      .where(eq(messageReactions.messageId, input.messageId));
    return summarizeReactions(rows, userId).get(input.messageId) ?? [];
  });
  const audience = await conversationRealtimeAudience(db, input.conversationId);
  const notifiable = new Set(
    await filterNotifiableRecipients(
      db,
      userId,
      audience.participantIds.filter((id) => id !== userId),
    ),
  );
  for (const recipientId of realtimeRecipientIds({
    senderId: userId,
    participantIds: audience.participantIds,
    approvedMemberIds: audience.approvedMemberIds,
    notifiableIds: notifiable,
  })) {
    publishRealtime(recipientId, {
      type: "message",
      conversationId: input.conversationId,
      messageId: input.messageId,
    });
  }
  return { reactions: result };
}
