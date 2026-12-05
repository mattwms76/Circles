import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createReceiptWriteController,
  createTextReplayAdapter,
  operationIdOf,
  textPayloadOf,
  TEXT_WRITE_TIMEOUT_MS,
  type OperationClient,
  type WriteDraft,
} from "../lib/receipt-write-client";
import {
  OutboxBoundaryError,
  type TextReplayAdapter,
} from "../lib/text-outbox";
import type {
  ReconcileWriteInput,
  WriteReceipt,
} from "../shared/write-operations";
const actor = { actorId: 7, credentialGeneration: 1 };
const id = "operation-client-000001";
function receipt(
  input: ReconcileWriteInput,
  status: WriteReceipt["status"] = "committed",
): WriteReceipt {
  return {
    kind: input.kind,
    operationId: operationIdOf(input),
    status,
    entityId: status === "committed" ? 99 : null,
  };
}
afterEach(() => vi.useRealTimers());
describe("receipt-first producers (transport doubles, not HTTP/provider/native proof)", () => {
  it.each<WriteDraft>([
    { kind: "post", text: " hello ", mediaType: "text", circleId: 2 },
    { kind: "comment", text: " hello ", postId: 2 },
    { kind: "message", text: " hello ", conversationId: 2 },
  ])(
    "keeps the same $kind operation through a lost acknowledgement and changed visible draft",
    async (draft) => {
      const writer = createReceiptWriteController(() => id);
      const reconcile = vi.fn(async (input: ReconcileWriteInput) =>
        receipt(input, "absent"),
      );
      const send = vi
        .fn(async (input: ReconcileWriteInput) => ({ receipt: receipt(input) }))
        .mockRejectedValueOnce({ data: { code: "INTERNAL_SERVER_ERROR" } });
      await expect(
        writer.execute(draft, { reconcile, send }, actor, () => true),
      ).rejects.toBeDefined();
      expect(writer.current()?.text).toBe("hello");
      await writer.execute(
        { ...draft, text: "changed" },
        { reconcile, send },
        actor,
        () => true,
      );
      expect(send.mock.calls.map(([input]) => operationIdOf(input))).toEqual([
        id,
        id,
      ]);
      expect(send.mock.calls[1]![0].text).toBe("hello");
      expect(writer.current()).toBeNull();
    },
  );
  it.each(["committed", "removed"] as const)(
    "does not resend a %s original receipt after audience loss",
    async (status) => {
      const writer = createReceiptWriteController(() => id);
      const adapter: TextReplayAdapter = {
        reconcile: async (input) => receipt(input, status),
        send: vi.fn(),
      };
      const result = await writer.execute(
        { kind: "comment", postId: 2, text: "hello" },
        adapter,
        actor,
        () => true,
      );
      expect(result.status).toBe(status);
      expect(adapter.send).not.toHaveBeenCalled();
    },
  );
  it("rejects a foreign or malformed receipt and retains the original", async () => {
    const writer = createReceiptWriteController(() => id);
    await expect(
      writer.execute(
        { kind: "message", text: "hello", conversationId: 2 },
        {
          reconcile: async () => ({
            kind: "message",
            operationId: "other-operation-id",
            status: "committed",
            entityId: 3,
          }),
          send: vi.fn(),
        },
        actor,
        () => true,
      ),
    ).rejects.toThrow("settlement");
    expect(operationIdOf(writer.current()!)).toBe(id);
  });
  it("suppresses late A results after A→B→A credential replacement", async () => {
    let current = true;
    let finish!: (value: WriteReceipt) => void;
    const writer = createReceiptWriteController(() => id);
    const adapter: TextReplayAdapter = {
      reconcile: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      send: vi.fn(),
    };
    const result = writer.execute(
      { kind: "message", text: "hello", conversationId: 2 },
      adapter,
      actor,
      () => current,
    );
    current = false;
    finish({
      kind: "message",
      operationId: id,
      status: "committed",
      entityId: 3,
    });
    await expect(result).rejects.toBeInstanceOf(OutboxBoundaryError);
    expect(adapter.send).not.toHaveBeenCalled();
  });
  it("refuses to convert media posts/messages into a text queue", () => {
    expect(() =>
      textPayloadOf({
        kind: "post",
        text: "hello",
        mediaType: "photo",
        media: "managed",
        clientPublishId: id,
      }),
    ).toThrow("Only text");
    expect(() =>
      textPayloadOf({
        kind: "message",
        text: "hello",
        media: "managed",
        conversationId: 3,
        clientMessageId: id,
      }),
    ).toThrow("Only text");
  });
  it("dispatches only original operation inputs with actor affinity and finite abortable timeouts", async () => {
    vi.useFakeTimers();
    const pending = vi.fn(
      (_input: unknown, _options?: { signal: AbortSignal }) =>
        new Promise<WriteReceipt>(() => undefined),
    );
    const client: OperationClient = {
      reconcileOperation: { mutate: pending },
      publishOperation: { mutate: vi.fn() },
      commentOperation: { mutate: vi.fn() },
      sendMessageOperation: { mutate: vi.fn() },
    };
    const adapter = createTextReplayAdapter(client);
    const input: ReconcileWriteInput = {
      kind: "message",
      conversationId: 2,
      text: "hello",
      clientMessageId: id,
    };
    const promise = adapter.reconcile(input, actor);
    const assertion = expect(promise).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(TEXT_WRITE_TIMEOUT_MS);
    await assertion;
    expect(pending.mock.calls[0]![0]).toEqual({ ...input, viewerScope: 7 });
    expect(pending.mock.calls[0]![1]!.signal.aborted).toBe(true);
  });
  it.each(["absent", "committed", "removed"] as const)(
    "receipt-only settlement of %s never falls through to a fresh write",
    async (status) => {
      const writer = createReceiptWriteController(() => id);
      writer.prepare({
        kind: "message",
        conversationId: 2,
        text: " original ",
      });
      const adapter: TextReplayAdapter = {
        reconcile: async (input) => receipt(input, status),
        send: vi.fn(),
      };
      expect(
        (await writer.reconcileOnly(adapter, actor, () => true)).status,
      ).toBe(status);
      expect(adapter.send).not.toHaveBeenCalled();
      if (status === "absent") expect(writer.current()?.text).toBe("original");
      else expect(writer.current()).toBeNull();
    },
  );
});
