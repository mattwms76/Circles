import type { InfiniteData } from "@tanstack/react-query";
import type { Message } from "../shared/social";
import {
  mergeMessageHistoryPages,
  MESSAGE_PAGE_DEFAULT_LIMIT,
  maximumDeliveredMessageId,
} from "../shared/message-pagination";
import type { RealtimeEvent } from "../server/realtime-bus";
import type { TypingHint } from "../shared/write-operations";
export type ChatRealtimeScope = {
  actorId: number;
  isCurrent(): boolean;
  onTyping?(hint: TypingHint): void;
};

export type MessageWindowCache = InfiniteData<Message[]> & {
  /** A disjoint refetch must not advance a watermark across an unseen authorized interval. */
  messageWindowGap?: { previousNewestMessageId: number };
};

/** UI read acknowledgement target. An initial fresh window is allowed; disjoint rollover is held
 * until exclusive-ID older pages bridge to the previously delivered window (or exhaust history). */
export function contiguousMessageReadTarget(
  cache: MessageWindowCache | undefined,
  conversationId: number,
  bridgeThroughId = cache?.messageWindowGap?.previousNewestMessageId,
): number | undefined {
  if (!cache?.pages.length) return undefined;
  if (bridgeThroughId !== undefined) {
    let bridged = false;
    for (let i = 1; i < cache.pages.length; i += 1) {
      const previous = cache.pages[i - 1]!;
      const page = cache.pages[i]!;
      const expectedCursor = Math.min(...previous.map((row) => row.id));
      if (
        cache.pageParams[i] !== expectedCursor ||
        page.some(
          (row) =>
            row.conversationId !== conversationId || row.id >= expectedCursor,
        )
      )
        return undefined;
      if (
        page.length < MESSAGE_PAGE_DEFAULT_LIMIT ||
        page.some((row) => row.id <= bridgeThroughId)
      ) {
        bridged = true;
        break;
      }
    }
    if (!bridged) return undefined;
  }
  return maximumDeliveredMessageId(cache.pages[0]!, conversationId);
}

/** React Query may replace auxiliary cache fields on fetchNextPage. Keep the gap fence in this
 * actor/credential/conversation-owned state, not solely in query-data metadata. */
export function createContiguousMessageReadCoordinator(
  scope: {
    actorId: number;
    credentialGeneration: number;
    conversationId: number;
  },
  currentScope: () => {
    actorId: number;
    credentialGeneration: number;
    conversationId: number;
  } | null,
) {
  let valid = true;
  let previousIds = new Set<number>();
  let previousMaximum: number | undefined;
  let bridgeThroughId: number | undefined;
  return {
    observe(cache: MessageWindowCache | undefined): number | undefined {
      const current = currentScope();
      if (
        !valid ||
        current?.actorId !== scope.actorId ||
        current.credentialGeneration !== scope.credentialGeneration ||
        current.conversationId !== scope.conversationId
      ) {
        previousIds.clear();
        previousMaximum = undefined;
        bridgeThroughId = undefined;
        return undefined;
      }
      const first = cache?.pages[0] ?? [];
      if (first.some((row) => row.conversationId !== scope.conversationId))
        return undefined;
      const maximum = maximumDeliveredMessageId(first, scope.conversationId);
      const ids = new Set(first.map((row) => row.id));
      if (cache?.messageWindowGap && bridgeThroughId === undefined)
        bridgeThroughId = cache.messageWindowGap.previousNewestMessageId;
      if (first.length < MESSAGE_PAGE_DEFAULT_LIMIT)
        bridgeThroughId = undefined;
      else if (
        previousMaximum !== undefined &&
        !first.some((row) => previousIds.has(row.id)) &&
        bridgeThroughId === undefined
      )
        bridgeThroughId = previousMaximum;
      const target = contiguousMessageReadTarget(
        cache,
        scope.conversationId,
        bridgeThroughId,
      );
      if (target !== undefined) bridgeThroughId = undefined;
      previousIds = ids;
      previousMaximum = maximum;
      return target;
    },
    invalidate() {
      valid = false;
      previousIds.clear();
      bridgeThroughId = undefined;
      previousMaximum = undefined;
    },
  };
}

type LiveChatRealtimeUtils = {
  social: {
    messages: {
      fetch(input: {
        conversationId: number;
        limit?: number;
        viewerScope?: number;
      }): Promise<Message[]>;
      getInfiniteData(input: {
        conversationId: number;
        limit?: number;
        viewerScope?: number;
      }): InfiniteData<Message[]> | undefined;
      setInfiniteData(
        input: { conversationId: number; limit?: number; viewerScope?: number },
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

function messagesQueryInput(conversationId: number, scope?: ChatRealtimeScope) {
  return {
    conversationId,
    limit: MESSAGE_PAGE_DEFAULT_LIMIT,
    ...(scope ? { viewerScope: scope.actorId } : {}),
  };
}

/**
 * Merges a freshly fetched live page into the cached infinite transcript without
 * dropping older pages. Duplicate message ids collapse to one row (optimistic
 * sends and streamed arrivals).
 */
export function mergeLiveMessagesCache(
  existing: MessageWindowCache | undefined,
  livePage: readonly Message[],
  expectedConversationId?: number,
): MessageWindowCache {
  if (!existing?.pages.length) {
    return {
      pages: [
        livePage.filter(
          (row) =>
            expectedConversationId === undefined ||
            row.conversationId === expectedConversationId,
        ),
      ],
      pageParams: [undefined],
    };
  }
  const previousFirst = existing.pages[0]!;
  const conversationId =
    expectedConversationId ??
    previousFirst[0]?.conversationId ??
    livePage[0]?.conversationId;
  const fresh = livePage.filter((row) => row.conversationId === conversationId);
  const previous = previousFirst.filter(
    (row) => row.conversationId === conversationId,
  );
  const freshIds = new Set(fresh.map((row) => row.id));
  // A full page with no overlap may have an arbitrary unseen interval. Reset to the newly
  // delivered contiguous window rather than joining two islands and acknowledging the gap.
  // A short page is authoritative exhaustion (including empty/deleted conversations).
  if (fresh.length < MESSAGE_PAGE_DEFAULT_LIMIT) {
    return { pages: [fresh.slice()], pageParams: [undefined] };
  }
  if (!previous.some((row) => freshIds.has(row.id))) {
    return {
      pages: [fresh.slice()],
      pageParams: [undefined],
      ...(previous.length
        ? {
            messageWindowGap: {
              previousNewestMessageId: Math.max(
                ...previous.map((row) => row.id),
              ),
            },
          }
        : {}),
    };
  }
  const oldestFreshId = Math.min(...fresh.map((row) => row.id));
  // Fresh page replaces its ID range (removed/hidden rows must not survive). Spill below it is
  // retained in the first page rather than sliced away, so the original older-page cursor stays valid.
  const mergedFirst = mergeMessageHistoryPages([
    fresh,
    previous.filter((row) => row.id < oldestFreshId),
  ]);
  // Bound rollover memory without manufacturing a short terminal page/cursor or unseen gaps.
  if (mergedFirst.length > 1_000)
    return { pages: [fresh.slice()], pageParams: [undefined] };
  return { ...existing, pages: [mergedFirst, ...existing.pages.slice(1)] };
}

async function refreshActiveThread(
  utils: LiveChatRealtimeUtils,
  conversationId: number,
  scope?: ChatRealtimeScope,
): Promise<void> {
  if (scope && !scope.isCurrent()) return;
  const input = messagesQueryInput(conversationId, scope);
  const livePage = await utils.social.messages.fetch(input);
  if (scope && !scope.isCurrent()) return;
  utils.social.messages.setInfiniteData(input, (existing) =>
    mergeLiveMessagesCache(existing, livePage, conversationId),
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
  scope?: ChatRealtimeScope,
): void {
  if (scope && !scope.isCurrent()) return;
  if (event.type === "message") {
    void utils.social.conversations.invalidate();
    void utils.social.conversationsPage.invalidate();
    if (activeConversationId === event.conversationId) {
      void utils.social.messages.invalidate();
    }
    return;
  }
  if (isTypingHint(event)) {
    if (
      event.type === "typing" &&
      activeConversationId === event.conversationId
    )
      scope?.onTyping?.(event);
    return;
  }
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
  scope?: ChatRealtimeScope,
): Promise<void> {
  if (scope && !scope.isCurrent()) return;
  if (event.type === "message") {
    refreshInboxSnapshot(utils, activeConversationId, event.conversationId);
    if (activeConversationId === event.conversationId) {
      // The transcript is patched precisely so an open thread does not refetch its
      // whole history for one arrival.
      await refreshActiveThread(utils, event.conversationId, scope);
    }
    return;
  }
  if (isTypingHint(event)) {
    if (
      event.type === "typing" &&
      activeConversationId === event.conversationId
    )
      scope?.onTyping?.(event);
    return;
  }
  refreshActivitySnapshot(utils);
}
