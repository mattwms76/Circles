import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearOfflineDraftOutbox,
  enqueueOfflineDraft,
  flushOfflineDraftOutbox,
  listOfflineDrafts,
  subscribeOfflineDrafts,
} from "../lib/offline-draft-outbox";

afterEach(() => clearOfflineDraftOutbox());

describe("offline outbox: replies, posts and change notifications", () => {
  it("keeps a message's reply target and ignores an invalid one", () => {
    enqueueOfflineDraft(1, {
      id: "draft-a-0000000000000000",
      kind: "message",
      conversationId: 4,
      text: "hi",
      replyToMessageId: 12,
    });
    enqueueOfflineDraft(1, {
      id: "draft-b-0000000000000000",
      kind: "message",
      conversationId: 4,
      text: "yo",
      replyToMessageId: -3,
    });
    const [first, second] = listOfflineDrafts(1);
    expect(first).toMatchObject({ kind: "message", replyToMessageId: 12 });
    expect(second).not.toHaveProperty("replyToMessageId");
  });

  it("queues posts and comments and flushes them in order, once each", async () => {
    enqueueOfflineDraft(1, {
      id: "post-0000000000000000",
      kind: "post",
      text: "hello",
      circleId: 9,
    });
    enqueueOfflineDraft(1, {
      id: "comment-0000000000000",
      kind: "comment",
      postId: 5,
      text: "nice",
    });
    const sent: string[] = [];
    const result = await flushOfflineDraftOutbox(1, async (item) => {
      sent.push(item.kind);
    });
    expect(sent).toEqual(["post", "comment"]);
    expect(result).toEqual({ sent: 2, remaining: 0 });
  });

  it("tells subscribers when the outbox changes, until they unsubscribe", async () => {
    const listener = vi.fn();
    const stop = subscribeOfflineDrafts(listener);
    enqueueOfflineDraft(1, {
      id: "comment-1111111111111",
      kind: "comment",
      postId: 5,
      text: "one",
    });
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    clearOfflineDraftOutbox();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
