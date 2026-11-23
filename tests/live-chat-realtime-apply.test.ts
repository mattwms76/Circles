import { describe, expect, it, vi } from "vitest";
import type { Message } from "../shared/social";
import {
  applyHealthyRealtimeEvent,
  invalidateForRealtimeEvent,
  mergeLiveMessagesCache,
} from "../lib/live-chat-realtime-apply";
import { MESSAGE_PAGE_DEFAULT_LIMIT } from "../shared/message-pagination";

function message(id: number): Message {
  return {
    id,
    conversationId: 3,
    author: {
      id: 1,
      name: "A",
      handle: "a",
      avatar: "",
      bio: "",
      followers: 0,
      following: 0,
    },
    text: `m${id}`,
    media: null,
    createdAt: new Date(id).toISOString(),
    read: false,
  };
}

describe("mergeLiveMessagesCache", () => {
  it("deduplicates optimistic and streamed copies by message id", () => {
    const existing = {
      pages: [[message(1), message(2)]],
      pageParams: [undefined],
    };
    const merged = mergeLiveMessagesCache(existing, [message(2), message(3)]);
    expect(merged.pages[0]!.map((row) => row.id)).toEqual([1, 2, 3]);
  });

  it("caps the live page to the configured default limit", () => {
    const existing = {
      pages: [
        Array.from({ length: MESSAGE_PAGE_DEFAULT_LIMIT }, (_, i) =>
          message(i + 1),
        ),
      ],
      pageParams: [undefined],
    };
    const merged = mergeLiveMessagesCache(existing, [message(999)]);
    expect(merged.pages[0]!).toHaveLength(MESSAGE_PAGE_DEFAULT_LIMIT);
    expect(merged.pages[0]!.at(-1)?.id).toBe(999);
    expect(merged.pages).toHaveLength(1);
  });
});

describe("applyHealthyRealtimeEvent", () => {
  it("patches the active thread and inbox instead of invalidating", async () => {
    const fetch = vi.fn(async () => [message(4)]);
    const setInfiniteData = vi.fn();
    const conversationsFetch = vi.fn(async () => [{ id: 3 }]);
    const setConversations = vi.fn();
    const utils = {
      social: {
        messages: {
          fetch,
          getInfiniteData: vi.fn(),
          setInfiniteData,
          invalidate: vi.fn(),
        },
        conversations: {
          fetch: conversationsFetch,
          setData: setConversations,
          invalidate: vi.fn(),
        },
        conversationsPage: { invalidate: vi.fn() },
      },
      activity: {
        list: { fetch: vi.fn(), setData: vi.fn(), invalidate: vi.fn() },
        unreadCount: { fetch: vi.fn(), setData: vi.fn(), invalidate: vi.fn() },
      },
    };
    await applyHealthyRealtimeEvent(
      utils,
      { type: "message", conversationId: 3, messageId: 4 },
      3,
      10,
    );
    expect(fetch).toHaveBeenCalledWith({
      conversationId: 3,
      limit: MESSAGE_PAGE_DEFAULT_LIMIT,
    });
    expect(setInfiniteData).toHaveBeenCalled();
    expect(conversationsFetch).toHaveBeenCalledWith({ viewerScope: 10 });
    expect(setConversations).toHaveBeenCalledWith({ viewerScope: 10 }, [
      { id: 3 },
    ]);
    expect(utils.social.messages.invalidate).not.toHaveBeenCalled();
    expect(utils.social.conversations.invalidate).not.toHaveBeenCalled();
  });

  it("falls back to invalidate helpers while the stream is unhealthy", () => {
    const utils = {
      social: {
        messages: {
          fetch: vi.fn(),
          getInfiniteData: vi.fn(),
          setInfiniteData: vi.fn(),
          invalidate: vi.fn(),
        },
        conversations: {
          fetch: vi.fn(),
          setData: vi.fn(),
          invalidate: vi.fn(),
        },
        conversationsPage: { invalidate: vi.fn() },
      },
      activity: {
        list: { fetch: vi.fn(), setData: vi.fn(), invalidate: vi.fn() },
        unreadCount: { fetch: vi.fn(), setData: vi.fn(), invalidate: vi.fn() },
      },
    };
    invalidateForRealtimeEvent(
      utils,
      { type: "message", conversationId: 3, messageId: 4 },
      3,
    );
    expect(utils.social.conversations.invalidate).toHaveBeenCalled();
    expect(utils.social.messages.invalidate).toHaveBeenCalled();
  });
});
