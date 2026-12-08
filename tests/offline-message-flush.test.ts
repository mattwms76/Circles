import { beforeEach, describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";

import {
  clearOfflineDraftOutbox,
  enqueueOfflineDraft,
  flushOfflineDraftOutbox,
  listOfflineDrafts,
  queuedCommentPayload,
} from "../lib/offline-draft-outbox";

describe("offline message outbox", () => {
  beforeEach(() => clearOfflineDraftOutbox());

  it("keeps a message that fails to send and replays it with its idempotency key", async () => {
    enqueueOfflineDraft(7, {
      id: "retry-1",
      kind: "message",
      conversationId: 3,
      text: "hello",
    });
    const sent: string[] = [];
    let online = false;
    const send = async (item: { id: string }) => {
      if (!online) throw new Error("network");
      sent.push(item.id);
    };
    expect(await flushOfflineDraftOutbox(7, send)).toEqual({
      sent: 0,
      remaining: 1,
    });
    online = true;
    expect(await flushOfflineDraftOutbox(7, send)).toEqual({
      sent: 1,
      remaining: 0,
    });
    expect(sent).toEqual(["retry-1"]);
    expect(listOfflineDrafts(7)).toEqual([]);
  });

  it("retries a queued comment with the draft id so a lost response is not a second comment", () => {
    expect(
      queuedCommentPayload({
        id: "11111111-1111-4111-8111-111111111111",
        postId: 4,
        text: "see you there",
      }),
    ).toEqual({
      postId: 4,
      text: "see you there",
      clientCommentId: "11111111-1111-4111-8111-111111111111",
    });
    expect(
      readFileSync("hooks/use-offline-message-flush.ts", "utf8"),
    ).toContain("queuedCommentPayload(item)");
  });
});
