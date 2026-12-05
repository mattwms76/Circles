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
  it("deduplicates overlapping delivered live pages without dropping the rollover boundary", () => {
    const existing = {
      pages: [Array.from({ length: 100 }, (_, i) => message(i + 101))],
      pageParams: [undefined],
    };
    const merged = mergeLiveMessagesCache(
      existing,
      Array.from({ length: 100 }, (_, i) => message(i + 102)),
    );
    expect(merged.pages[0]!.map((row) => row.id)).toEqual(
      Array.from({ length: 101 }, (_, i) => i + 101),
    );
    expect(new Set(merged.pages[0]!.map((row) => row.id)).size).toBe(101);
  });

  it("bounds rollover memory by resetting to a full authoritative page instead of slicing an unseen gap", () => {
    const existing = {
      pages: [Array.from({ length: 1000 }, (_, i) => message(i + 1))],
      pageParams: [undefined],
    };
    const fresh = Array.from({ length: MESSAGE_PAGE_DEFAULT_LIMIT }, (_, i) =>
      message(i + 902),
    );
    const merged = mergeLiveMessagesCache(existing, fresh);
    expect(merged.pages[0]!).toHaveLength(MESSAGE_PAGE_DEFAULT_LIMIT);
    expect(merged.pages[0]!.at(-1)?.id).toBe(1001);
    expect(merged.pages[0]![0]?.id).toBe(902);
    expect(merged.pageParams).toEqual([undefined]);
  });
});

describe("applyHealthyRealtimeEvent", () => {
  function realtimeUtils() {
    return {
      social: {
        messages: {
          fetch: vi.fn(async () => [message(4)]),
          getInfiniteData: vi.fn(),
          setInfiniteData: vi.fn(),
          invalidate: vi.fn(),
        },
        conversations: { invalidate: vi.fn() },
        conversationsPage: { invalidate: vi.fn() },
        messageRequests: { invalidate: vi.fn() },
      },
      activity: {
        list: { invalidate: vi.fn() },
        unreadCount: { invalidate: vi.fn() },
      },
    };
  }

  it("patches the open transcript and invalidates the inbox, never fetching a bogus inbox shape", async () => {
    const utils = realtimeUtils();

    await applyHealthyRealtimeEvent(
      utils,
      { type: "message", conversationId: 3, messageId: 4 },
      3,
    );

    // The open thread is merged precisely, so its history is not refetched.
    expect(utils.social.messages.fetch).toHaveBeenCalledWith({
      conversationId: 3,
      limit: MESSAGE_PAGE_DEFAULT_LIMIT,
    });
    expect(utils.social.messages.setInfiniteData).toHaveBeenCalled();
    expect(utils.social.messages.invalidate).not.toHaveBeenCalled();

    // The inbox list and exact-thread metadata are refetched through their real keys.
    expect(utils.social.conversationsPage.invalidate).toHaveBeenCalled();
    expect(utils.social.conversations.invalidate).toHaveBeenCalled();
  });

  it("does not touch an unopened thread's metadata", async () => {
    const utils = realtimeUtils();

    await applyHealthyRealtimeEvent(
      utils,
      { type: "message", conversationId: 9, messageId: 4 },
      3,
    );

    expect(utils.social.messages.fetch).not.toHaveBeenCalled();
    expect(utils.social.conversationsPage.invalidate).toHaveBeenCalled();
    // The open thread is conversation 3, not 9.
    expect(utils.social.conversations.invalidate).not.toHaveBeenCalled();
  });

  it("invalidates the viewer-scoped activity queries instead of writing undefined keys", async () => {
    const utils = realtimeUtils();

    await applyHealthyRealtimeEvent(utils, { type: "activity" }, null);

    expect(utils.activity.list.invalidate).toHaveBeenCalled();
    expect(utils.activity.unreadCount.invalidate).toHaveBeenCalled();
    // New message requests are announced with the same hint.
    expect(utils.social.messageRequests.invalidate).toHaveBeenCalled();
  });

  it("ignores typing hints instead of refetching activity", async () => {
    const utils = realtimeUtils();
    const typing = {
      type: "typing" as const,
      conversationId: 3,
      userId: 7,
      expiresAt: Date.now() + 5_000,
    };

    await applyHealthyRealtimeEvent(utils, typing, 3);
    invalidateForRealtimeEvent(utils, typing, 3);

    expect(utils.activity.list.invalidate).not.toHaveBeenCalled();
    expect(utils.activity.unreadCount.invalidate).not.toHaveBeenCalled();
    expect(utils.social.messageRequests.invalidate).not.toHaveBeenCalled();
    expect(utils.social.conversationsPage.invalidate).not.toHaveBeenCalled();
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
        messageRequests: { invalidate: vi.fn() },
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
