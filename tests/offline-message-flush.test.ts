import { beforeEach, describe, expect, it } from "vitest";

import {
  clearOfflineDraftOutbox,
  enqueueOfflineDraft,
  flushOfflineDraftOutbox,
  listOfflineDrafts,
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
});
