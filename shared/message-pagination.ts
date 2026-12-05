import type { Message } from "./social";

/** The live conversation page size, small enough for periodic polling. */
export const MESSAGE_PAGE_DEFAULT_LIMIT = 100;
/** The server rejects request sizes above this bound. */
export const MESSAGE_PAGE_MAX_LIMIT = 200;

/** Database pagination and read watermarks are ordered by immutable ID, never wall-clock time. */
function compareMessagesById(
  left: Pick<Message, "id">,
  right: Pick<Message, "id">,
): number {
  return left.id - right.id;
}

/** Maximum actually delivered authorized ID; invalid/foreign rows never influence acknowledgements. */
export function maximumDeliveredMessageId(
  page: readonly Pick<Message, "id" | "conversationId">[],
  conversationId: number,
): number | undefined {
  let maximum: number | undefined;
  for (const row of page)
    if (
      row.conversationId === conversationId &&
      Number.isSafeInteger(row.id) &&
      row.id > 0
    )
      maximum = Math.max(maximum ?? 0, row.id);
  return maximum;
}

/**
 * Combines newest-first query pages into one ascending transcript without duplicate rows when a
 * polling refetch overlaps older history. The first occurrence wins because React Query keeps the
 * live (newest) page first.
 */
export function mergeMessageHistoryPages(
  pages: readonly (readonly Message[])[],
  expectedConversationId = pages.flatMap((page) => page.slice(0, 1))[0]
    ?.conversationId,
): Message[] {
  const messagesById = new Map<number, Message>();
  for (const page of pages) {
    for (const message of page) {
      if (
        message.conversationId === expectedConversationId &&
        Number.isSafeInteger(message.id) &&
        message.id > 0 &&
        !messagesById.has(message.id)
      )
        messagesById.set(message.id, message);
    }
  }
  return [...messagesById.values()].sort(compareMessagesById);
}

/**
 * Returns the exclusive older-than cursor for a full ascending page. A short page is exhaustive;
 * the caller must not issue an acknowledgement or another history request for an empty page.
 */
export function olderMessagePageCursor(
  page: readonly Pick<Message, "id">[],
  pageLimit = MESSAGE_PAGE_DEFAULT_LIMIT,
): number | undefined {
  if (page.length < pageLimit) return undefined;
  return page.reduce(
    (oldestId, message) => Math.min(oldestId, message.id),
    page[0]?.id,
  );
}
