import { isPositiveSafeId, isRecord } from "../shared/guards";
import {
  WRITE_OPERATION_ID,
  type ReconcileWriteInput,
  type WriteReceipt,
} from "../shared/write-operations";

export const TEXT_OUTBOX_MAX_ITEMS = 25;
export const TEXT_OUTBOX_MAX_UTF16 = 5_000;
export const TEXT_OUTBOX_MAX_SERIALIZED_UTF16 = 160_000;
export type OutboxActor = { actorId: number; credentialGeneration: number };
export type TextOutboxPayload =
  | { kind: "post"; text: string; circleId: number | null }
  | { kind: "comment"; text: string; postId: number }
  | { kind: "message"; text: string; conversationId: number };
export type TextOutboxStatus = "queued" | "pending" | "ambiguous" | "error";
export type TextOutboxItem = TextOutboxPayload & {
  operationId: string;
  queuedAt: number;
  status: TextOutboxStatus;
  attempts: number;
};
/** No in-memory fallback. Storage must resolve only after its declared durable boundary succeeds. */
export type TextOutboxStorage = {
  durability: "native-secure-store" | "browser-local-storage";
  read(actorId: number): Promise<string | null>;
  write(actorId: number, serialized: string): Promise<void>;
  clear(actorId: number): Promise<void>;
};
export type TextReplayAdapter = {
  reconcile(
    input: ReconcileWriteInput,
    actor: Readonly<OutboxActor>,
  ): Promise<WriteReceipt>;
  send(
    input: ReconcileWriteInput,
    actor: Readonly<OutboxActor>,
  ): Promise<{ receipt: WriteReceipt }>;
};
export class OutboxBoundaryError extends Error {
  constructor() {
    super("The initiating account is no longer current");
  }
}
export class OutboxStorageError extends Error {
  constructor() {
    super("Offline draft storage is unavailable");
  }
}
const actorWork = new Map<number, Promise<unknown>>();
const registered = new Set<{ invalidate(): Promise<void> }>();
const failedCleanup = new Map<number, TextOutboxStorage>();
const pendingActorCleanup = new Map<number, () => Promise<void>>();
const actorCleanupRequired = new Set<number>();
/** Register before platform initialization: logout must also clear a cold-start/locked queue. */
export function registerTextOutboxActorCleanup(
  actorId: number,
  factory: () => Promise<TextOutboxStorage>,
): () => void {
  const clear = async () => {
    await (await factory()).clear(actorId);
  };
  pendingActorCleanup.set(actorId, clear);
  // Keep only the non-secret actor/factory registration through ordinary teardown so
  // a later logout also owns an unloaded queue. Successful cleanup removes it.
  return () => undefined;
}
let cleanupOutcome: Promise<{ status: "cleared" | "failed" }> = Promise.resolve(
  { status: "cleared" },
);
/** Called at logout/actor eviction; each fence is synchronous, while cleanup outcomes are awaitable. */
export function invalidateTextOutboxes(): Promise<{
  status: "cleared" | "failed";
}> {
  const initializations = [...pendingActorCleanup].map(([actorId, clear]) => {
    actorCleanupRequired.add(actorId);
    return serializeActorWork(actorId, async () => {
      try {
        await clear();
        if (pendingActorCleanup.get(actorId) === clear) {
          pendingActorCleanup.delete(actorId);
          actorCleanupRequired.delete(actorId);
        }
        return true;
      } catch {
        return false;
      }
    });
  });
  const retries = [...failedCleanup].map(([actorId, storage]) =>
    serializeActorWork(actorId, async () => {
      try {
        await storage.clear(actorId);
        if (failedCleanup.get(actorId) === storage)
          failedCleanup.delete(actorId);
        return true;
      } catch {
        return false;
      }
    }),
  );
  const cleanup = [...registered].map((outbox) =>
    outbox.invalidate().then(
      () => true,
      () => false,
    ),
  );
  cleanupOutcome = Promise.all([
    ...initializations,
    ...retries,
    ...cleanup,
  ]).then((results) => ({
    status:
      results.some((value) => !value) ||
      failedCleanup.size ||
      pendingActorCleanup.size
        ? "failed"
        : "cleared",
  }));
  return cleanupOutcome;
}
/** The UI logout outcome must await this; memory/access clearing is not proof durable deletion succeeded. */
export function awaitTextOutboxCleanup(): Promise<{
  status: "cleared" | "failed";
}> {
  return cleanupOutcome;
}

function serializeActorWork<T>(
  actorId: number,
  action: () => Promise<T>,
): Promise<T> {
  const previous = actorWork.get(actorId) ?? Promise.resolve();
  const result = previous.catch(() => undefined).then(action);
  actorWork.set(actorId, result);
  void result
    .finally(() => {
      if (actorWork.get(actorId) === result) actorWork.delete(actorId);
    })
    .catch(() => undefined);
  return result;
}
function normalizePayload(input: TextOutboxPayload): TextOutboxPayload {
  if (!isRecord(input) || typeof input.text !== "string")
    throw new Error("Invalid text draft");
  const text = input.text.trim();
  if (!text || text.length > TEXT_OUTBOX_MAX_UTF16)
    throw new Error("Invalid text draft length");
  const allowed =
    input.kind === "post"
      ? ["kind", "text", "circleId"]
      : input.kind === "comment"
        ? ["kind", "text", "postId"]
        : ["kind", "text", "conversationId"];
  if (Object.keys(input).some((key) => !allowed.includes(key)))
    throw new Error("Only text drafts are supported");
  if (
    input.kind === "post" &&
    (input.circleId === null || isPositiveSafeId(input.circleId))
  )
    return { kind: "post", text, circleId: input.circleId };
  if (input.kind === "comment" && isPositiveSafeId(input.postId))
    return { kind: "comment", text, postId: input.postId };
  if (input.kind === "message" && isPositiveSafeId(input.conversationId))
    return { kind: "message", text, conversationId: input.conversationId };
  throw new Error("Invalid text draft parent");
}
function payloadOf(item: TextOutboxItem): TextOutboxPayload {
  return item.kind === "post"
    ? { kind: item.kind, text: item.text, circleId: item.circleId }
    : item.kind === "comment"
      ? { kind: item.kind, text: item.text, postId: item.postId }
      : {
          kind: item.kind,
          text: item.text,
          conversationId: item.conversationId,
        };
}
export function textOutboxOperationInput(
  item: TextOutboxItem,
): ReconcileWriteInput {
  if (item.kind === "post")
    return {
      kind: "post",
      text: item.text,
      mediaType: "text",
      ...(item.circleId !== null ? { circleId: item.circleId } : {}),
      clientPublishId: item.operationId,
    };
  if (item.kind === "comment")
    return {
      kind: "comment",
      text: item.text,
      postId: item.postId,
      clientCommentId: item.operationId,
    };
  return {
    kind: "message",
    text: item.text,
    conversationId: item.conversationId,
    clientMessageId: item.operationId,
  };
}
function parseItems(raw: string | null, actor: OutboxActor): TextOutboxItem[] {
  if (raw === null) return [];
  if (raw.length > TEXT_OUTBOX_MAX_SERIALIZED_UTF16)
    throw new OutboxStorageError();
  const data: unknown = JSON.parse(raw);
  if (
    !isRecord(data) ||
    data.version !== 2 ||
    data.actorId !== actor.actorId ||
    !Number.isSafeInteger(data.credentialGeneration) ||
    Number(data.credentialGeneration) < 0 ||
    !Array.isArray(data.items) ||
    data.items.length > TEXT_OUTBOX_MAX_ITEMS
  )
    throw new OutboxStorageError();
  // Credential generations fence continuations, not draft identity: a reauthenticated same actor
  // may explicitly load its own queue. No prior generation's network result can settle this instance.
  const ids = new Set<string>();
  return data.items.map((value) => {
    if (
      !isRecord(value) ||
      typeof value.operationId !== "string" ||
      !WRITE_OPERATION_ID.test(value.operationId) ||
      ids.has(value.operationId) ||
      !Number.isSafeInteger(value.queuedAt) ||
      Number(value.queuedAt) < 0 ||
      !Number.isSafeInteger(value.attempts) ||
      Number(value.attempts) < 0 ||
      !["queued", "pending", "ambiguous", "error"].includes(
        String(value.status),
      )
    )
      throw new OutboxStorageError();
    if (
      Object.keys(value).some(
        (key) =>
          ![
            "kind",
            "text",
            "circleId",
            "postId",
            "conversationId",
            "operationId",
            "queuedAt",
            "status",
            "attempts",
          ].includes(key),
      )
    )
      throw new OutboxStorageError();
    ids.add(value.operationId);
    const item = value as TextOutboxItem;
    const {
      operationId: _operationId,
      queuedAt: _queuedAt,
      attempts: _attempts,
      status: _status,
      ...storedPayload
    } = item;
    const payload = normalizePayload(storedPayload);
    if (payload.text !== item.text) throw new OutboxStorageError();
    return {
      ...payload,
      operationId: item.operationId,
      queuedAt: item.queuedAt,
      attempts: item.attempts,
      status: item.status === "pending" ? "ambiguous" : item.status,
    };
  });
}
export function createTextOutbox(options: {
  actor: OutboxActor;
  currentActor(): OutboxActor | null;
  storage: TextOutboxStorage;
  onChange?(items: readonly TextOutboxItem[]): void;
  onSettled?(
    item: Readonly<TextOutboxItem>,
    receipt: Readonly<WriteReceipt>,
  ): void;
}) {
  const actor = { ...options.actor };
  if (
    !isPositiveSafeId(actor.actorId) ||
    !Number.isSafeInteger(actor.credentialGeneration) ||
    actor.credentialGeneration < 0
  )
    throw new OutboxBoundaryError();
  let valid = true;
  let flush: Promise<{ settled: number; remaining: number }> | null = null;
  function assertCurrent() {
    const current = options.currentActor();
    if (
      !valid ||
      current?.actorId !== actor.actorId ||
      current.credentialGeneration !== actor.credentialGeneration
    )
      throw new OutboxBoundaryError();
  }
  async function read() {
    assertCurrent();
    let raw: string | null;
    try {
      raw = await options.storage.read(actor.actorId);
    } catch {
      throw new OutboxStorageError();
    }
    assertCurrent();
    try {
      return parseItems(raw, actor);
    } catch {
      throw new OutboxStorageError();
    }
  }
  async function write(items: TextOutboxItem[]) {
    assertCurrent();
    const serialized = JSON.stringify({
      version: 2,
      actorId: actor.actorId,
      credentialGeneration: actor.credentialGeneration,
      items,
    });
    if (serialized.length > TEXT_OUTBOX_MAX_SERIALIZED_UTF16)
      throw new OutboxStorageError();
    try {
      await options.storage.write(actor.actorId, serialized);
    } catch {
      throw new OutboxStorageError();
    }
    assertCurrent();
    try {
      options.onChange?.(items.map((item) => ({ ...item })));
    } catch {
      /* Durable queue state is authoritative, not a UI observer. */
    }
  }
  function validateReceipt(item: TextOutboxItem, receipt: WriteReceipt) {
    if (
      receipt.kind !== item.kind ||
      receipt.operationId !== item.operationId ||
      !["absent", "committed", "removed"].includes(receipt.status) ||
      (receipt.status === "committed"
        ? !isPositiveSafeId(receipt.entityId)
        : receipt.entityId !== null)
    )
      throw new Error("Invalid operation settlement");
  }
  const api = {
    durability: options.storage.durability,
    list: () => serializeActorWork(actor.actorId, read),
    enqueue: (
      operationId: string,
      payload: TextOutboxPayload,
      now = Date.now(),
    ) =>
      serializeActorWork(actor.actorId, async () => {
        assertCurrent();
        if (
          !WRITE_OPERATION_ID.test(operationId) ||
          !Number.isSafeInteger(now) ||
          now < 0
        )
          throw new Error("Invalid operation identity");
        const normalized = normalizePayload(payload);
        const items = await read();
        const existing = items.find((item) => item.operationId === operationId);
        if (existing) {
          if (
            JSON.stringify(payloadOf(existing)) !== JSON.stringify(normalized)
          )
            throw new Error("An unsettled operation cannot change payload");
          return { ...existing };
        }
        if (items.length >= TEXT_OUTBOX_MAX_ITEMS)
          throw new Error("The offline draft queue is full");
        const item: TextOutboxItem = {
          ...normalized,
          operationId,
          queuedAt: now,
          attempts: 0,
          status: "queued",
        };
        await write([...items, item]);
        return { ...item };
      }),
    retry: (operationId: string) =>
      serializeActorWork(actor.actorId, async () => {
        const items = await read();
        const item = items.find((entry) => entry.operationId === operationId);
        if (!item) return false;
        item.status = "queued";
        await write(items);
        return true;
      }),
    /** Explicit user discard is not a server cancellation: an ambiguous write may already exist. */
    discard: (operationId: string) =>
      serializeActorWork(actor.actorId, async () => {
        const items = await read();
        const next = items.filter((item) => item.operationId !== operationId);
        if (next.length === items.length) return false;
        await write(next);
        return true;
      }),
    replay(adapter: TextReplayAdapter) {
      assertCurrent();
      if (flush) return flush;
      const job = serializeActorWork(actor.actorId, async () => {
        let items = await read();
        let settled = 0;
        while (items.length) {
          const item = items[0]!;
          if (item.status === "error") break; // Explicit retry is required after an admission failure.
          item.status = "pending";
          item.attempts = Math.min(item.attempts + 1, Number.MAX_SAFE_INTEGER);
          await write(items);
          let receipt: WriteReceipt;
          try {
            assertCurrent();
            receipt = await adapter.reconcile(
              textOutboxOperationInput(item),
              actor,
            );
            assertCurrent();
            validateReceipt(item, receipt);
            if (receipt.status === "absent") {
              // Only a serialized same-ID send may settle absence. Never mint a replacement ID.
              const result = await adapter.send(
                textOutboxOperationInput(item),
                actor,
              );
              assertCurrent();
              receipt = result.receipt;
              validateReceipt(item, receipt);
            }
            if (receipt.status === "absent")
              throw new Error("Operation remains ambiguous");
          } catch (error) {
            assertCurrent();
            item.status =
              isRecord(error) &&
              isRecord(error.data) &&
              [
                "BAD_REQUEST",
                "UNAUTHORIZED",
                "FORBIDDEN",
                "NOT_FOUND",
                "CONFLICT",
                "PRECONDITION_FAILED",
                "PAYLOAD_TOO_LARGE",
              ].includes(String(error.data.code))
                ? "error"
                : "ambiguous";
            await write(items);
            break; // FIFO: never pass an unresolved head item.
          }
          items = items.slice(1);
          await write(items); // Removal is not reported until durable settlement metadata succeeds.
          assertCurrent();
          try {
            options.onSettled?.({ ...item }, receipt);
          } catch {
            /* A UI observer cannot turn durable settlement into an unsent outcome. */
          }
          settled += 1;
        }
        return { settled, remaining: items.length };
      });
      flush = job;
      void job
        .finally(() => {
          if (flush === job) flush = null;
        })
        .catch(() => undefined);
      return job;
    },
    /** Ordinary app teardown fences callbacks but preserves acknowledged durable drafts. */
    detach() {
      valid = false;
      registered.delete(api);
    },
    invalidate() {
      valid = false; // Synchronous fence, including slow storage/network completions.
      registered.delete(api);
      failedCleanup.set(actor.actorId, options.storage);
      return serializeActorWork(actor.actorId, async () => {
        try {
          await options.storage.clear(actor.actorId);
          if (failedCleanup.get(actor.actorId) === options.storage)
            failedCleanup.delete(actor.actorId);
        } catch {
          throw new OutboxStorageError();
        }
      });
    },
  };
  registered.add(api);
  return api;
}
