import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTextOutbox,
  invalidateTextOutboxes,
  OutboxBoundaryError,
  OutboxStorageError,
  type OutboxActor,
  type TextOutboxStorage,
} from "../lib/text-outbox";
import { createChunkedTextOutboxStorage } from "../lib/text-outbox-storage-core";
import { createWriteAttemptTracker } from "../lib/write-attempt";
import { enqueueOfflineDraft } from "../lib/offline-draft-outbox";
const ID = "operation-message-0001";
const ID2 = "operation-message-0002";
afterEach(() => {
  vi.unstubAllGlobals();
  return invalidateTextOutboxes();
});
function fixture() {
  let current: OutboxActor | null = { actorId: 7, credentialGeneration: 1 };
  const map = new Map<number, string>();
  const storage: TextOutboxStorage = {
    durability: "native-secure-store",
    read: vi.fn(async (actor) => map.get(actor) ?? null),
    write: vi.fn(async (actor, raw) => {
      map.set(actor, raw);
    }),
    clear: vi.fn(async (actor) => {
      map.delete(actor);
    }),
  };
  const onSettled = vi.fn();
  const box = createTextOutbox({
    actor: current,
    currentActor: () => current,
    storage,
    onSettled,
  });
  return {
    box,
    storage,
    map,
    onSettled,
    switchActor: (value: OutboxActor | null) => {
      current = value;
    },
  };
}
describe("durable actor-scoped text replay (storage/provider doubles, not native proof)", () => {
  it("legacy native compatibility path refuses to label memory as a durable queued item", () => {
    vi.stubGlobal("window", undefined);
    expect(
      enqueueOfflineDraft(7, {
        id: ID,
        kind: "message",
        text: "hello",
        conversationId: 3,
      }),
    ).toBeNull();
  });
  it("refuses media, invalid parents, blank/over-limit UTF-16 and changed stable IDs", async () => {
    const { box } = fixture();
    await expect(
      box.enqueue("bad", { kind: "message", text: "hello", conversationId: 3 }),
    ).rejects.toThrow();
    await expect(
      box.enqueue(ID, { kind: "message", text: "hello", conversationId: 0 }),
    ).rejects.toThrow();
    await expect(
      box.enqueue(ID, {
        kind: "message",
        text: "😀".repeat(2501),
        conversationId: 3,
      }),
    ).rejects.toThrow();
    await expect(
      box.enqueue(ID, {
        kind: "message",
        text: "hello",
        conversationId: 3,
        media: "x",
      } as never),
    ).rejects.toThrow("Only text");
    await box.enqueue(ID, {
      kind: "message",
      text: " hello ",
      conversationId: 3,
    });
    await expect(
      box.enqueue(ID, { kind: "message", text: "changed", conversationId: 3 }),
    ).rejects.toThrow("cannot change");
    expect((await box.list())[0]?.text).toBe("hello");
  });
  it("does not call an item queued before durable storage acknowledges it", async () => {
    const { box, storage } = fixture();
    vi.mocked(storage.write).mockRejectedValueOnce(new Error("quota"));
    await expect(
      box.enqueue(ID, { kind: "post", text: "hello", circleId: null }),
    ).rejects.toBeInstanceOf(OutboxStorageError);
    expect(await box.list()).toEqual([]);
  });
  it("reconciles original receipts first and never resends a committed or removed operation", async () => {
    const { box, onSettled } = fixture();
    await box.enqueue(ID, { kind: "comment", text: "hello", postId: 3 });
    await box.enqueue(ID2, {
      kind: "message",
      text: "hello",
      conversationId: 3,
    });
    const reconcile = vi.fn(async (input) => ({
      kind: input.kind,
      operationId:
        input.kind === "comment"
          ? input.clientCommentId
          : input.clientMessageId,
      status: input.kind === "comment" ? "committed" : "removed",
      entityId: input.kind === "comment" ? 99 : null,
    }));
    const send = vi.fn();
    expect(await box.replay({ reconcile, send } as never)).toEqual({
      settled: 2,
      remaining: 0,
    });
    expect(send).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledTimes(2);
  });
  it("serializes concurrent flushes, retains ambiguity and stops FIFO at the unresolved head", async () => {
    const { box } = fixture();
    await box.enqueue(ID, {
      kind: "message",
      text: "hello",
      conversationId: 3,
    });
    await box.enqueue(ID2, {
      kind: "message",
      text: "next",
      conversationId: 3,
    });
    const adapter = {
      reconcile: vi.fn(async () => ({
        kind: "message",
        operationId: ID,
        status: "absent",
        entityId: null,
      })),
      send: vi.fn(async () => {
        throw { data: { code: "INTERNAL_SERVER_ERROR" } };
      }),
    };
    const first = box.replay(adapter as never);
    expect(box.replay(adapter as never)).toBe(first);
    expect(await first).toEqual({ settled: 0, remaining: 2 });
    expect(adapter.send).toHaveBeenCalledTimes(1);
    expect((await box.list())[0]).toMatchObject({
      operationId: ID,
      status: "ambiguous",
    });
  });
  it("fences slow send results on A→B→A and removes storage after pending writes finish", async () => {
    const { box, map, switchActor, onSettled } = fixture();
    await box.enqueue(ID, {
      kind: "message",
      text: "hello",
      conversationId: 3,
    });
    let finish!: (value: unknown) => void;
    let started!: () => void;
    const sending = new Promise<void>((resolve) => {
      started = resolve;
    });
    const replay = box.replay({
      reconcile: async () => ({
        kind: "message",
        operationId: ID,
        status: "absent",
        entityId: null,
      }),
      send: async () => {
        started();
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    } as never);
    await sending;
    switchActor({ actorId: 8, credentialGeneration: 2 });
    const cleanup = box.invalidate();
    switchActor({ actorId: 7, credentialGeneration: 3 });
    finish({
      receipt: {
        kind: "message",
        operationId: ID,
        status: "committed",
        entityId: 10,
      },
    });
    await expect(replay).rejects.toBeInstanceOf(OutboxBoundaryError);
    await cleanup;
    expect(onSettled).not.toHaveBeenCalled();
    expect(map.has(7)).toBe(false);
    await expect(box.list()).rejects.toBeInstanceOf(OutboxBoundaryError);
  });
  it("bounds the queue to 25 immutable text items", async () => {
    const { box } = fixture();
    for (let i = 0; i < 25; i++)
      await box.enqueue(`operation-message-${String(i).padStart(4, "0")}`, {
        kind: "post",
        text: "hello",
        circleId: null,
      });
    await expect(
      box.enqueue("operation-message-overflow", {
        kind: "post",
        text: "hello",
        circleId: null,
      }),
    ).rejects.toThrow("full");
    expect(await box.list()).toHaveLength(25);
  });
});
describe("chunked storage boundary", () => {
  it("keeps old manifest on interrupted writes, chunks astral text below byte cap and clears abandoned chunks", async () => {
    const values = new Map<string, string>();
    const set = vi.fn(async (key: string, value: string) => {
      expect(Buffer.byteLength(value)).toBeLessThanOrEqual(1800);
      values.set(key, value);
    });
    const storage = createChunkedTextOutboxStorage(
      {
        get: async (key) => values.get(key) ?? null,
        set,
        remove: async (key) => {
          values.delete(key);
        },
      },
      "native-secure-store",
    );
    await storage.write(7, "old");
    set.mockRejectedValueOnce(new Error("device locked"));
    await expect(storage.write(7, "new")).rejects.toThrow();
    expect(await storage.read(7)).toBe("old");
    const text = "😀".repeat(2500);
    await storage.write(7, text);
    expect(await storage.read(7)).toBe(text);
    await storage.clear(7);
    expect(values.size).toBe(0);
  });
});
describe("stable operation attempts", () => {
  it("does not settle absence or fresh authority denial after an ambiguous operation", () => {
    const tracker = createWriteAttemptTracker(
      "comment",
      (value: { text: string; postId: number }) => ({
        ...value,
        text: value.text.trim(),
      }),
    );
    const attempt = tracker.prepare({ text: " hello ", postId: 3 }, () => ID);
    tracker.markSubmitted();
    expect(
      tracker.settle({
        kind: "comment",
        operationId: ID,
        status: "absent",
        entityId: null,
      }),
    ).toBe(false);
    expect(tracker.prepare({ text: "hello", postId: 3 }, () => ID2)).toBe(
      attempt,
    );
    expect(() =>
      tracker.prepare({ text: "changed", postId: 3 }, () => ID2),
    ).toThrow("Reconcile");
    expect(
      tracker.settle({
        kind: "comment",
        operationId: ID,
        status: "removed",
        entityId: null,
      }),
    ).toBe(true);
  });
});
