import { isRecord } from "../shared/guards";
export const MAX_MESSAGE_TEXT_LENGTH = 10_000;
export const MAX_VISIBLE_UNREAD_COUNT = 999;

export type InboxMatchState = "content" | "empty" | "no-match";

type ConversationMetadata = {
  id: number;
};

/**
 * A chat deep link must identify exactly one positive safe integer. Arrays are
 * deliberately rejected rather than silently selecting the first route value.
 */
export function positiveSafeConversationId(
  value: string | string[] | undefined,
): number | null {
  if (Array.isArray(value) || !value || !/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Mirrors the router's trimmed 10,000-character message limit. */
export function messageTextIsWithinLimit(text: string): boolean {
  return text.trim().length <= MAX_MESSAGE_TEXT_LENGTH;
}

/**
 * Operational errors can follow a durable commit. A structured response alone is not settlement.
 * Once an earlier request was ambiguous, reconcile its receipt before treating any later denial as final.
 */
export function isDefinitiveMessageApplicationError(error: unknown): boolean {
  if (!isRecord(error)) return false;

  const data = isRecord(error.data) ? error.data : null;
  const shape = isRecord(error.shape) ? error.shape : null;
  const shapeData = shape && isRecord(shape.data) ? shape.data : null;
  const code = data?.code ?? shapeData?.code;
  return [
    "BAD_REQUEST",
    "UNAUTHORIZED",
    "FORBIDDEN",
    "NOT_FOUND",
    "PAYLOAD_TOO_LARGE",
  ].includes(String(code));
}

/**
 * A name is renderable only when the current account-scoped metadata response
 * contains the requested conversation ID. Route metadata is never authority.
 */
export function authorizedConversationMetadata<T extends ConversationMetadata>(
  conversations: readonly T[] | null | undefined,
  conversationId: number,
): T | null {
  if (!Number.isSafeInteger(conversationId) || conversationId <= 0) return null;
  return (
    conversations?.find(
      (conversation) =>
        Number.isSafeInteger(conversation.id) &&
        conversation.id === conversationId,
    ) ?? null
  );
}

/** Distinguishes an actually empty inbox from active search/filter no-matches. */
export function inboxMatchState({
  conversationCount,
  filteredCount,
  filter,
  search,
}: {
  conversationCount: number;
  filteredCount: number;
  filter: string;
  search: string;
}): InboxMatchState {
  // Both counts can be zero because the server already applied the criteria.
  // Active criteria do not establish that the underlying inbox is empty.
  if (filteredCount <= 0 && (filter !== "All" || search.trim().length > 0)) {
    return "no-match";
  }
  if (conversationCount <= 0) return "empty";
  return "content";
}

/**
 * Keep the fixed visual rail bounded while the caller continues to expose the
 * original server count in its accessibility value.
 */
export function visibleUnreadCount(unread: number): string {
  if (!Number.isSafeInteger(unread) || unread <= 0) return "0";
  return unread > MAX_VISIBLE_UNREAD_COUNT
    ? `${MAX_VISIBLE_UNREAD_COUNT}+`
    : String(unread);
}
