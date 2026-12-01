import type { InfiniteData } from "@tanstack/react-query";
import type { Message } from "../shared/social";
import {
  mergeMessageHistoryPages,
  MESSAGE_PAGE_DEFAULT_LIMIT,
} from "../shared/message-pagination";
import type { RealtimeEvent } from "../server/realtime-bus";

export type LiveChatRealtimeUtils = {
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
    conversations: {
      // Exact-thread only: the server requires `conversationId`, so the inbox must never
      // be fetched through this procedure (see `conversationsInput` in social-router).
      invalidate(): void | Promise<void>;
    };
    conversationsPage: {
      invalidate(): void | Promise<void>;
    };
  };
  activity: {
    list: {
      fetch(): Promise<unknown>;
      setData(input: undefined, data: unknown): void;
      invalidate(): void | Promise<void>;
    };
    unreadCount: {
      fetch(): Promise<unknown>;
      setData(input: undefined, data: unknown): void;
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

async function refreshInboxSnapshot(
  utils: LiveChatRealtimeUtils,
): Promise<void> {
  // The inbox is the paginated `conversationsPage` query. Invalidation refetches only
  // the mounted inbox views; exact-thread `conversations` and transcripts are untouched.
  await utils.social.conversationsPage.invalidate();
}

async function refreshActivitySnapshot(
  utils: LiveChatRealtimeUtils,
): Promise<void> {
  const [list, unreadCount] = await Promise.all([
    utils.activity.list.fetch(),
    utils.activity.unreadCount.fetch(),
  ]);
  utils.activity.list.setData(undefined, list);
  utils.activity.unreadCount.setData(undefined, unreadCount);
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
  void utils.activity.list.invalidate();
  void utils.activity.unreadCount.invalidate();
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
    // The inbox refresh must not hold back the open thread, so both run together.
    await Promise.all([
      refreshInboxSnapshot(utils),
      activeConversationId === event.conversationId
        ? refreshActiveThread(utils, event.conversationId)
        : Promise.resolve(),
    ]);
    return;
  }
  await refreshActivitySnapshot(utils);
}
