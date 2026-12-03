import type { InfiniteData } from "@tanstack/react-query";
import type { Message } from "../shared/social";
import {
  mergeMessageHistoryPages,
  MESSAGE_PAGE_DEFAULT_LIMIT,
} from "../shared/message-pagination";
import type { RealtimeEvent } from "../server/realtime-bus";

type LiveChatRealtimeUtils = {
  social: {
    messages: {
      fetch(input: {
        conversationId: number;
        limit?: number;
      }): Promise<Message[]>;
      getInfiniteData(input: {
        conversationId: number;
        limit?: number;
      }): InfiniteData<Message[]> | undefined;
      setInfiniteData(
        input: { conversationId: number; limit?: number },
        updater: (
          data: InfiniteData<Message[]> | undefined,
        ) => InfiniteData<Message[]> | undefined,
      ): void;
      invalidate(): void | Promise<void>;
    };
    /**
     * Exact-thread metadata, keyed by { conversationId, viewerScope }. The server requires
     * `conversationId`, so the inbox must never be fetched through this procedure (see
     * `conversationsInput` in social-router).
     */
    conversations: {
      invalidate(): void | Promise<void>;
    };
    conversationsPage: {
      invalidate(): void | Promise<void>;
    };
    /** Incoming message requests; the server sends an activity hint when one arrives. */
    messageRequests: {
      invalidate(): void | Promise<void>;
    };
  };
  activity: {
    /** Both are viewer-scoped queries; invalidate() matches every input variant. */
    list: {
      invalidate(): void | Promise<void>;
    };
    unreadCount: {
      invalidate(): void | Promise<void>;
    };
  };
};

function messagesQueryInput(conversationId: number) {
  return { conversationId, limit: MESSAGE_PAGE_DEFAULT_LIMIT };
}

/**
 * Merges a freshly fetched live page into the cached infinite transcript without
 * dropping older pages. Duplicate message ids collapse to one row (optimistic
 * sends and streamed arrivals).
 */
export function mergeLiveMessagesCache(
  existing: InfiniteData<Message[]> | undefined,
  livePage: readonly Message[],
): InfiniteData<Message[]> {
  if (!existing?.pages.length) {
    return { pages: [livePage.slice()], pageParams: [undefined] };
  }
  const mergedFirst = mergeMessageHistoryPages([livePage, existing.pages[0]!]);
  const trimmedFirst =
    mergedFirst.length > MESSAGE_PAGE_DEFAULT_LIMIT
      ? mergedFirst.slice(mergedFirst.length - MESSAGE_PAGE_DEFAULT_LIMIT)
      : mergedFirst;
  return {
    ...existing,
    pages: [trimmedFirst, ...existing.pages.slice(1)],
  };
}

async function refreshActiveThread(
  utils: LiveChatRealtimeUtils,
  conversationId: number,
): Promise<void> {
  const input = messagesQueryInput(conversationId);
  const livePage = await utils.social.messages.fetch(input);
  utils.social.messages.setInfiniteData(input, (existing) =>
    mergeLiveMessagesCache(existing, livePage),
  );
}

/**
 * The inbox is an infinite page query whose cache key is the full input object
 * ({ viewerScope, search, kind, limit, cursor }), and exact-thread metadata is keyed
 * by { conversationId, viewerScope }. Writing a snapshot under a hand-built key
 * creates an entry no observer reads, so both are invalidated instead: that refetches
 * only the mounted screens, which costs the same as the unhealthy fallback without
 * dropping the open transcript. Invalidation is not awaited, so the inbox refresh never
 * holds back the open thread's transcript patch.
 */
function refreshInboxSnapshot(
  utils: LiveChatRealtimeUtils,
  activeConversationId: number | null,
  eventConversationId: number,
): void {
  void utils.social.conversationsPage.invalidate();
  if (activeConversationId === eventConversationId) {
    void utils.social.conversations.invalidate();
  }
}

/**
 * Activity list and unread count are viewer-scoped queries. invalidate() matches every
 * input variant, so the badge and inbox refetch for the mounted viewer instead of
 * being written to an orphan `undefined`-keyed entry that nothing reads.
 */
function refreshActivitySnapshot(utils: LiveChatRealtimeUtils): void {
  void utils.activity.list.invalidate();
  void utils.activity.unreadCount.invalidate();
  // A new message request is announced with the same content-free activity hint, so the
  // Message Requests screen (when mounted) refetches now instead of on its backstop poll.
  void utils.social.messageRequests.invalidate();
}

/**
 * Typing indicators are short-lived hints with no cached query behind them. They must not
 * fall through to the activity refresh, or every typing burst would refetch the activity
 * list and badge.
 */
function isTypingHint(event: RealtimeEvent): boolean {
  return event.type === "typing";
}

/** Refetch-based fallback used while the SSE stream is down (or native). */
export function invalidateForRealtimeEvent(
  utils: LiveChatRealtimeUtils,
  event: RealtimeEvent,
  activeConversationId: number | null,
): void {
  if (event.type === "message") {
    void utils.social.conversations.invalidate();
    void utils.social.conversationsPage.invalidate();
    if (activeConversationId === event.conversationId) {
      void utils.social.messages.invalidate();
    }
    return;
  }
  if (isTypingHint(event)) return;
  refreshActivitySnapshot(utils);
}

/**
 * When the web SSE stream is healthy, patch React Query caches instead of
 * invalidating every subscribed conversation/message list.
 */
export async function applyHealthyRealtimeEvent(
  utils: LiveChatRealtimeUtils,
  event: RealtimeEvent,
  activeConversationId: number | null,
): Promise<void> {
  if (event.type === "message") {
    refreshInboxSnapshot(utils, activeConversationId, event.conversationId);
    if (activeConversationId === event.conversationId) {
      // The transcript is patched precisely so an open thread does not refetch its
      // whole history for one arrival.
      await refreshActiveThread(utils, event.conversationId);
    }
    return;
  }
  if (isTypingHint(event)) return;
  refreshActivitySnapshot(utils);
}
