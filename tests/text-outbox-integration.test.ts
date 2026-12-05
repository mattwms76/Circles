import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTextOutbox,
  invalidateTextOutboxes,
  registerTextOutboxActorCleanup,
  type TextOutboxStorage,
  type TextReplayAdapter,
} from "../lib/text-outbox";
import {
  logoutAndPurgeClientSession,
  clientLogoutOutcomeFromError,
  describeClientLogoutOutcome,
} from "../lib/client-session";
import type {
  ReconcileWriteInput,
  WriteReceipt,
} from "../shared/write-operations";
import { operationIdOf } from "../lib/receipt-write-client";
const actor = { actorId: 7, credentialGeneration: 1 };
const id = "operation-offline-00001";
function fixture() {
  const records = new Map<number, string>();
  const storage: TextOutboxStorage = {
    durability: "native-secure-store",
    read: async (key) => records.get(key) ?? null,
    write: vi.fn(async (key, value) => {
      records.set(key, value);
    }),
    clear: vi.fn(async (key) => {
      records.delete(key);
    }),
  };
  const create = () =>
    createTextOutbox({ actor, currentActor: () => actor, storage });
  return { records, storage, create };
}
afterEach(() => invalidateTextOutboxes());
describe("outbox/logout integration (storage and transport doubles)", () => {
  it("preserves acknowledged queued text through ordinary app teardown and reload with no media expansion", async () => {
    const { create } = fixture();
    const first = create();
    await first.enqueue(id, { kind: "comment", postId: 3, text: "hello" });
    first.detach();
    const second = create();
    expect(await second.list()).toMatchObject([
      { operationId: id, text: "hello", status: "queued" },
    ]);
  });
  it("reconciles pending cold-start operations rather than allocating a fresh identity", async () => {
    const { create, records } = fixture();
    records.set(
      7,
      JSON.stringify({
        version: 2,
        actorId: 7,
        credentialGeneration: 0,
        items: [
          {
            operationId: id,
            queuedAt: 1,
            attempts: 1,
            status: "pending",
            kind: "message",
            text: "hello",
            conversationId: 3,
          },
        ],
      }),
    );
    const box = create();
    expect((await box.list())[0]!.status).toBe("ambiguous");
    const send = vi.fn();
    await box.replay({
      reconcile: async () => ({
        kind: "message",
        operationId: id,
        status: "committed",
        entityId: 3,
      }),
      send,
    });
    expect(send).not.toHaveBeenCalled();
    expect(await box.list()).toEqual([]);
  });
  it("holds admission-error head and later items until explicit Retry, then sends identical payload", async () => {
    const { create } = fixture();
    const box = create();
    await box.enqueue(id, { kind: "post", text: "first", circleId: 3 });
    await box.enqueue(`${id}-2`, {
      kind: "comment",
      text: "second",
      postId: 3,
    });
    const adapter: TextReplayAdapter = {
      reconcile: vi.fn(
        async (input: ReconcileWriteInput): Promise<WriteReceipt> => ({
          kind: input.kind,
          operationId: operationIdOf(input),
          status: "absent",
          entityId: null,
        }),
      ),
      send: vi.fn(async () => {
        throw { data: { code: "FORBIDDEN" } };
      }),
    };
    await box.replay(adapter);
    expect((await box.list())[0]!.status).toBe("error");
    await box.replay(adapter);
    expect(adapter.reconcile).toHaveBeenCalledTimes(1);
    await box.retry(id);
    await box.replay(adapter);
    expect(adapter.reconcile).toHaveBeenCalledTimes(2);
    expect(vi.mocked(adapter.send).mock.calls[1]![0]).toMatchObject({
      text: "first",
      clientPublishId: id,
      circleId: 3,
    });
  });
  it("reconciles a committed receipt again if durable local removal fails, without a duplicate send", async () => {
    const { create, storage } = fixture();
    const box = create();
    await box.enqueue(id, {
      kind: "message",
      text: "hello",
      conversationId: 3,
    });
    let committed = false;
    const adapter: TextReplayAdapter = {
      reconcile: vi.fn(async (): Promise<WriteReceipt> => ({
        kind: "message",
        operationId: id,
        status: committed ? "committed" : "absent",
        entityId: committed ? 8 : null,
      })),
      send: vi.fn(async (): Promise<{ receipt: WriteReceipt }> => {
        committed = true;
        vi.mocked(storage.write).mockRejectedValueOnce(new Error("quota"));
        return {
          receipt: {
            kind: "message",
            operationId: id,
            status: "committed",
            entityId: 8,
          },
        };
      }),
    };
    await expect(box.replay(adapter)).rejects.toThrow("storage");
    await box.replay(adapter);
    expect(adapter.send).toHaveBeenCalledTimes(1);
    expect(await box.list()).toEqual([]);
  });
  it("reports failed secure clearing and keeps admission closed until a real retry clears it", async () => {
    const { create, storage, records } = fixture();
    const box = create();
    await box.enqueue(id, { kind: "comment", postId: 3, text: "hello" });
    vi.mocked(storage.clear).mockRejectedValueOnce(new Error("locked"));
    const removeBarrier = vi.fn(() => true);
    const options = {
      clearLocalCredentials: () => undefined,
      clearPrivateImageCaches: () => undefined,
      resetProtectedNavigation: () => undefined,
    };
    const barrier = {
      confirmPersisted: () => true,
      clearAfterConfirmedLogout: removeBarrier,
    };
    let error: unknown;
    try {
      await logoutAndPurgeClientSession(
        async () => undefined,
        new QueryClient(),
        options,
        barrier,
      );
    } catch (caught) {
      error = caught;
    }
    const outcome = clientLogoutOutcomeFromError(error)!;
    expect(outcome.purge.textOutbox?.status).toBe("failed");
    expect(describeClientLogoutOutcome(outcome).message).toContain(
      "queued text",
    );
    expect(removeBarrier).not.toHaveBeenCalled();
    expect(records.has(7)).toBe(true);
    const retry = await logoutAndPurgeClientSession(
      async () => undefined,
      new QueryClient(),
      options,
      barrier,
    );
    expect(retry.purge.textOutbox?.status).toBe("cleared");
    expect(removeBarrier).toHaveBeenCalledOnce();
    expect(records.has(7)).toBe(false);
  });
  it("clears an unloaded actor queue after provider teardown and retries platform initialization failure", async () => {
    const { storage, records } = fixture();
    records.set(7, "synthetic-old-queue");
    const factory = vi
      .fn(async () => storage)
      .mockRejectedValueOnce(new Error("locked"));
    const detach = registerTextOutboxActorCleanup(7, factory);
    detach();
    expect(await invalidateTextOutboxes()).toEqual({ status: "failed" });
    expect(records.has(7)).toBe(true);
    expect(await invalidateTextOutboxes()).toEqual({ status: "cleared" });
    expect(records.has(7)).toBe(false);
  });
});
