type ReadReceiptParticipant = {
  userId: number;
  lastReadMessageId: number;
  /** For circle conversations, only a currently approved member is an active receipt source. */
  approved?: boolean;
};

/**
 * Pure message helpers: read watermarks, content validation and previews.
 *
 * Extracted from social-messages.ts so the rules that decide "is this read", "is this a valid
 * message" and "what does it look like in a list" can be read and tested without a database.
 * No imports of the database layer belong in this module.
 */

function normalizedMessageReadWatermark(
  value: number | null | undefined,
): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : 0;
}

export function advanceMessageReadWatermark(
  currentMessageId: number | null | undefined,
  throughMessageId: number,
): number {
  return Math.max(
    normalizedMessageReadWatermark(currentMessageId),
    normalizedMessageReadWatermark(throughMessageId),
  );
}

export function messageIsReadThroughWatermark(
  messageId: number,
  lastReadMessageId: number | null | undefined,
): boolean {
  return (
    Number.isSafeInteger(messageId) &&
    messageId > 0 &&
    messageId <= normalizedMessageReadWatermark(lastReadMessageId)
  );
}

export function messageReadForViewer(input: {
  authorId: number;
  viewerId: number;
  kind: "direct" | "circle";
  messageId: number;
  viewerLastReadMessageId: number;
  participants: ReadReceiptParticipant[];
}): boolean {
  if (input.authorId !== input.viewerId) {
    return messageIsReadThroughWatermark(
      input.messageId,
      input.viewerLastReadMessageId,
    );
  }
  if (input.kind === "direct") {
    return input.participants.some(
      (participant) =>
        participant.userId !== input.authorId &&
        messageIsReadThroughWatermark(
          input.messageId,
          participant.lastReadMessageId,
        ),
    );
  }
  return input.participants.some(
    (participant) =>
      participant.userId !== input.authorId &&
      participant.approved === true &&
      messageIsReadThroughWatermark(
        input.messageId,
        participant.lastReadMessageId,
      ),
  );
}

/**
 * "Seen by N" for a circle chat: how many other approved members have read through your message.
 * Only the author sees it, and direct chats keep the plain Seen/Sent state instead.
 */
export function messageSeenByCount(input: {
  authorId: number;
  viewerId: number;
  kind: "direct" | "circle";
  messageId: number;
  participants: ReadReceiptParticipant[];
}): number | undefined {
  if (input.kind !== "circle" || input.authorId !== input.viewerId)
    return undefined;
  return input.participants.filter(
    (participant) =>
      participant.userId !== input.authorId &&
      participant.approved === true &&
      messageIsReadThroughWatermark(
        input.messageId,
        participant.lastReadMessageId,
      ),
  ).length;
}

/**
 * A direct-chat participant always counts. A circle-chat participant counts only while they
 * still have an approved membership — leaving the circle keeps the participant row.
 */
export function approvedForReceipt(
  kind: "direct" | "circle",
  userId: number,
  activeMemberIds: ReadonlySet<number>,
): boolean {
  return kind === "direct" || activeMemberIds.has(userId);
}

/**
 * Who should hear that a conversation changed. Circle chats intersect the participant rows
 * with current approved members, so someone who left is not told the chat is still active.
 * Direct chats use the participant rows. `notifiableIds` already drops blocks and the other
 * age space.
 */
export function realtimeRecipientIds(input: {
  senderId: number;
  participantIds: readonly number[];
  approvedMemberIds: ReadonlySet<number> | null;
  notifiableIds: ReadonlySet<number>;
}): number[] {
  return input.participantIds.filter((id) => {
    if (id === input.senderId) return false;
    if (input.approvedMemberIds && !input.approvedMemberIds.has(id))
      return false;
    return input.notifiableIds.has(id);
  });
}

export function hasMessageContent(
  text: string,
  media?: string | null,
): boolean {
  return Boolean(text.trim() || media?.trim());
}

const CLIENT_MESSAGE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$/;

export function isValidClientMessageId(value: string): boolean {
  return CLIENT_MESSAGE_ID.test(value);
}

export function messagePreview(
  message: { text: string; media: string | null } | undefined,
): string {
  if (!message) return "No messages yet";
  return (
    message.text.trim() || (message.media ? "Attachment" : "No messages yet")
  );
}

export type MessagePageOptions = {
  /** Exclusive older-than message ID. Omit it to receive the newest live page. */
  cursor?: number;
  /** Bounded page size; router validation rejects values outside the public contract. */
  limit?: number;
};
