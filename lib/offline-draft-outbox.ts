import { isPositiveSafeId } from "../shared/guards";
import { invalidateTextOutboxes } from "./text-outbox";
import { WRITE_OPERATION_ID } from "../shared/write-operations";

/** @deprecated New producers must use createTextOutbox and its async platform durable adapter. */

export const OFFLINE_DRAFT_OUTBOX_STORAGE_KEY =
  "circles.offline-draft-outbox.v1";
export const OFFLINE_DRAFT_MAX_ITEMS = 25;
export const OFFLINE_DRAFT_MAX_TEXT_LENGTH = 5_000;

export type OfflineDraftItem =
  | {
      id: string;
      kind: "post";
      text: string;
      circleId: number | null;
      queuedAt: number;
    }
  | {
      id: string;
      kind: "comment";
      postId: number;
      text: string;
      queuedAt: number;
    }
  | {
      id: string;
      kind: "message";
      conversationId: number;
      text: string;
      queuedAt: number;
    };

type StoredOutbox = {
  version: 1;
  actorId: number;
  items: OfflineDraftItem[];
};

let legacyGeneration = 0;

function readStorage(): string | null {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.getItem === "function"
    ) {
      return window.localStorage.getItem(OFFLINE_DRAFT_OUTBOX_STORAGE_KEY);
    }
  } catch {
    // Storage is explicitly unavailable; never label memory as a durable queue.
  }
  return null;
}

function writeStorage(serialized: string): boolean {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.setItem === "function"
    ) {
      window.localStorage.setItem(OFFLINE_DRAFT_OUTBOX_STORAGE_KEY, serialized);
      return true;
    }
  } catch {
    // An unsuccessful durable write cannot mark a draft queued.
  }
  return false;
}

/**
 * Synchronously wipes any queued offline drafts so logouts and account switches never retain or
 * replay a prior actor's unsent posts, comments, or messages.
 */
export function clearOfflineDraftOutbox(): void {
  void invalidateTextOutboxes();
  legacyGeneration += 1;
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.removeItem === "function"
    ) {
      window.localStorage.removeItem(OFFLINE_DRAFT_OUTBOX_STORAGE_KEY);
    }
  } catch {
    // Access/replay is fenced even if browser deletion is unavailable.
  }
}

export function listOfflineDrafts(actorId: number): OfflineDraftItem[] {
  if (!isPositiveSafeId(actorId)) return [];
  const raw = readStorage();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Partial<StoredOutbox>;
    if (
      parsed?.version !== 1 ||
      parsed.actorId !== actorId ||
      !Array.isArray(parsed.items)
    ) {
      // An old actor continuation must never erase a replacement actor's queue.
      return [];
    }
    return parsed.items.slice(0, OFFLINE_DRAFT_MAX_ITEMS);
  } catch {
    // Invalid legacy storage is unavailable, not authority to erase another active outbox.
    return [];
  }
}

export function enqueueOfflineDraft(
  actorId: number,
  draft:
    | { id: string; kind: "post"; text: string; circleId?: number | null }
    | { id: string; kind: "comment"; postId: number; text: string }
    | { id: string; kind: "message"; conversationId: number; text: string },
  now = Date.now(),
): OfflineDraftItem | null {
  if (!isPositiveSafeId(actorId)) return null;
  const id = draft.id.trim();
  const text = draft.text.trim();
  if (
    !WRITE_OPERATION_ID.test(id) ||
    !text ||
    text.length > OFFLINE_DRAFT_MAX_TEXT_LENGTH
  )
    return null;

  let normalized: OfflineDraftItem;
  if (draft.kind === "post") {
    const circleId = draft.circleId ?? null;
    if (circleId !== null && !isPositiveSafeId(circleId)) return null;
    normalized = { id, kind: "post", text, circleId, queuedAt: now };
  } else if (draft.kind === "comment") {
    if (!isPositiveSafeId(draft.postId)) return null;
    normalized = {
      id,
      kind: "comment",
      postId: draft.postId,
      text,
      queuedAt: now,
    };
  } else {
    if (!isPositiveSafeId(draft.conversationId)) return null;
    normalized = {
      id,
      kind: "message",
      conversationId: draft.conversationId,
      text,
      queuedAt: now,
    };
  }

  const previous = listOfflineDrafts(actorId);
  const sameId = previous.find((item) => item.id === id);
  if (sameId) {
    const { queuedAt: _queuedAt, ...payload } = sameId;
    const { queuedAt: _now, ...nextPayload } = normalized;
    return JSON.stringify(payload) === JSON.stringify(nextPayload)
      ? sameId
      : null;
  }
  const existing = previous;
  if (existing.length >= OFFLINE_DRAFT_MAX_ITEMS) return null;
  const next: StoredOutbox = {
    version: 1,
    actorId,
    items: [...existing, normalized],
  };
  return writeStorage(JSON.stringify(next)) ? normalized : null;
}

export function removeOfflineDraft(actorId: number, draftId: string): boolean {
  if (!isPositiveSafeId(actorId)) return false;
  const existing = listOfflineDrafts(actorId);
  const filtered = existing.filter((item) => item.id !== draftId);
  if (filtered.length === existing.length) return false;
  return writeStorage(
    JSON.stringify({
      version: 1,
      actorId,
      items: filtered,
    } satisfies StoredOutbox),
  );
}

/**
 * Replays queued drafts in FIFO order for `actorId`, removing each item as soon as `send`
 * resolves and retaining any item whose `send` rejects so it can be retried on the next reconnect.
 */
export async function flushOfflineDraftOutbox(
  actorId: number,
  send: (item: OfflineDraftItem) => Promise<void>,
): Promise<{ sent: number; remaining: number }> {
  if (!isPositiveSafeId(actorId)) return { sent: 0, remaining: 0 };
  const generation = legacyGeneration;
  const items = listOfflineDrafts(actorId);
  let sent = 0;
  for (const item of items) {
    // Re-check that the actor's outbox was not cleared mid-flush (e.g. by logout).
    if (
      generation !== legacyGeneration ||
      !listOfflineDrafts(actorId).some((current) => current.id === item.id)
    ) {
      break;
    }
    try {
      await send(item);
      if (generation !== legacyGeneration) break;
      if (!removeOfflineDraft(actorId, item.id)) break;
      sent += 1;
    } catch {
      // Keep the exact ID; FIFO never passes an unresolved head item.
      break;
    }
  }
  return { sent, remaining: listOfflineDrafts(actorId).length };
}
