import type {
  ReconcileWriteInput,
  WriteReceipt,
} from "../shared/write-operations";
import {
  OutboxBoundaryError,
  type OutboxActor,
  type TextOutboxPayload,
  type TextReplayAdapter,
} from "./text-outbox";
import { createSecureWriteOperationId } from "./write-operation-id";

export type WriteDraft =
  | Omit<Extract<ReconcileWriteInput, { kind: "post" }>, "clientPublishId">
  | Omit<Extract<ReconcileWriteInput, { kind: "comment" }>, "clientCommentId">
  | Omit<Extract<ReconcileWriteInput, { kind: "message" }>, "clientMessageId">;
export function operationIdOf(input: ReconcileWriteInput): string {
  return input.kind === "post"
    ? input.clientPublishId
    : input.kind === "comment"
      ? input.clientCommentId
      : input.clientMessageId;
}
export function assertWriteReceipt(
  input: ReconcileWriteInput,
  receipt: WriteReceipt,
): void {
  if (
    receipt.kind !== input.kind ||
    receipt.operationId !== operationIdOf(input) ||
    !["absent", "committed", "removed"].includes(receipt.status) ||
    (receipt.status === "committed"
      ? !Number.isSafeInteger(receipt.entityId) || Number(receipt.entityId) <= 0
      : receipt.entityId !== null)
  )
    throw new Error("Operation settlement could not be confirmed");
}
export function textPayloadOf(input: ReconcileWriteInput): TextOutboxPayload {
  if (input.kind === "post") {
    if (input.media || input.mediaPoster || input.mediaType !== "text")
      throw new Error("Only text can be queued");
    return { kind: "post", text: input.text, circleId: input.circleId ?? null };
  }
  if (input.kind === "message") {
    if (input.media) throw new Error("Only text can be queued");
    return {
      kind: "message",
      text: input.text,
      conversationId: input.conversationId,
    };
  }
  return { kind: "comment", text: input.text, postId: input.postId };
}
/** One mounted actor/resource owns this controller. Failure never proves noncommit. */
export function createReceiptWriteController(
  createId = createSecureWriteOperationId,
) {
  let original: ReconcileWriteInput | null = null;
  let active = false;
  function prepare(draft: WriteDraft): ReconcileWriteInput {
    if (original) return original;
    const operationId = createId();
    const payload = { ...draft, text: draft.text.trim() };
    original =
      payload.kind === "post"
        ? { ...payload, clientPublishId: operationId }
        : payload.kind === "comment"
          ? { ...payload, clientCommentId: operationId }
          : { ...payload, clientMessageId: operationId };
    return original;
  }
  return {
    current: () => original,
    isActive: () => active,
    prepare,
    clear() {
      original = null;
    },
    /** Permission loss can settle an immutable submitted operation, never send it. */
    async reconcileOnly(
      adapter: TextReplayAdapter,
      actor: OutboxActor,
      isCurrent: () => boolean,
    ): Promise<WriteReceipt> {
      if (active || !original)
        throw new Error("No unsettled operation is available");
      const input = original;
      if (!isCurrent()) throw new OutboxBoundaryError();
      active = true;
      try {
        const receipt = await adapter.reconcile(input, actor);
        if (!isCurrent()) throw new OutboxBoundaryError();
        assertWriteReceipt(input, receipt);
        if (receipt.status !== "absent") original = null;
        return receipt;
      } finally {
        active = false;
      }
    },
    async execute(
      draft: WriteDraft,
      adapter: TextReplayAdapter,
      actor: OutboxActor,
      isCurrent: () => boolean,
    ): Promise<WriteReceipt> {
      if (active) throw new Error("This operation is already pending");
      const assertCurrent = () => {
        if (!isCurrent()) throw new OutboxBoundaryError();
      };
      assertCurrent();
      const input = prepare(draft);
      active = true;
      try {
        let receipt = await adapter.reconcile(input, actor);
        assertCurrent();
        assertWriteReceipt(input, receipt);
        if (receipt.status === "absent") {
          receipt = (await adapter.send(input, actor)).receipt;
          assertCurrent();
          assertWriteReceipt(input, receipt);
        }
        if (receipt.status === "absent")
          throw new Error("Delivery remains unconfirmed");
        original = null;
        return receipt;
      } finally {
        active = false;
      }
    },
  };
}

export const TEXT_WRITE_TIMEOUT_MS = 20_000;
async function boundedRequest<T>(
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request(controller.signal),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(
            new Error(
              "Text operation response timed out; retain the original operation",
            ),
          );
        }, TEXT_WRITE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
export type OperationClient = {
  reconcileOperation: {
    mutate(
      input: ReconcileWriteInput & { viewerScope: number },
      options?: { signal: AbortSignal },
    ): Promise<WriteReceipt>;
  };
  publishOperation: {
    mutate(
      input: Omit<Extract<ReconcileWriteInput, { kind: "post" }>, "kind"> & {
        viewerScope: number;
      },
      options?: { signal: AbortSignal },
    ): Promise<{ receipt: WriteReceipt }>;
  };
  commentOperation: {
    mutate(
      input: Omit<Extract<ReconcileWriteInput, { kind: "comment" }>, "kind"> & {
        viewerScope: number;
      },
      options?: { signal: AbortSignal },
    ): Promise<{ receipt: WriteReceipt }>;
  };
  sendMessageOperation: {
    mutate(
      input: Omit<Extract<ReconcileWriteInput, { kind: "message" }>, "kind"> & {
        viewerScope: number;
      },
      options?: { signal: AbortSignal },
    ): Promise<{ receipt: WriteReceipt }>;
  };
};
/** The actor is transport affinity only. The server derives authority from its validated session. */
export function createTextReplayAdapter(
  client: OperationClient,
): TextReplayAdapter {
  return {
    async reconcile(input, actor) {
      return boundedRequest((signal) =>
        client.reconcileOperation.mutate(
          { ...input, viewerScope: actor.actorId },
          { signal },
        ),
      );
    },
    send(input, actor) {
      if (input.kind === "post") {
        const { kind: _kind, ...payload } = input;
        return boundedRequest((signal) =>
          client.publishOperation.mutate(
            { ...payload, viewerScope: actor.actorId },
            { signal },
          ),
        );
      }
      if (input.kind === "comment") {
        const { kind: _kind, ...payload } = input;
        return boundedRequest((signal) =>
          client.commentOperation.mutate(
            { ...payload, viewerScope: actor.actorId },
            { signal },
          ),
        );
      }
      const { kind: _kind, ...payload } = input;
      return boundedRequest((signal) =>
        client.sendMessageOperation.mutate(
          { ...payload, viewerScope: actor.actorId },
          { signal },
        ),
      );
    },
  };
}
