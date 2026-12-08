import { isPositiveSafeId } from "../shared/guards";

export const OFFLINE_DRAFT_OUTBOX_STORAGE_KEY =
  "circles.offline-draft-outbox.v1";
export const OFFLINE_DRAFT_MAX_ITEMS = 25;
export const OFFLINE_DRAFT_MAX_TEXT_LENGTH = 5_000;

/** The comment mutation a queued draft sends. The draft id is the idempotency key. */
export function queuedCommentPayload(item: {
  id: string;
  postId: number;
  text: string;
}) {
  return {
    postId: item.postId,
    text: item.text,
    clientCommentId: item.id,
  };
}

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
      replyToMessageId?: number;
      queuedAt: number;
    };

type StoredOutbox = {
  version: 1;
  actorId: number;
  items: OfflineDraftItem[];
};

let memoryOutbox: string | null = null;
const changeListeners = new Set<() => void>();

/** Calls `listener` whenever the outbox gains or loses a draft. Returns an unsubscribe. */
export function subscribeOfflineDrafts(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

function notifyChanged() {
  for (const listener of [...changeListeners]) listener();
}

function readStorage(): string | null {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.getItem === "function"
    ) {
      return window.localStorage.getItem(OFFLINE_DRAFT_OUTBOX_STORAGE_KEY);
    }
  } catch {
    // Fall back to in-memory mirror.
  }
  return memoryOutbox;
}

function writeStorage(serialized: string): void {
  memoryOutbox = serialized;
  void Promise.resolve().then(notifyChanged);
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.setItem === "function"
    ) {
      window.localStorage.setItem(OFFLINE_DRAFT_OUTBOX_STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore storage quota errors; in-memory mirror retains the outbox.
  }
}

/**
 * Synchronously wipes any queued offline drafts so logouts and account switches never retain or
 * replay a prior actor's unsent posts, comments, or messages.
 */
export function clearOfflineDraftOutbox(): void {
  memoryOutbox = null;
  void Promise.resolve().then(notifyChanged);
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.removeItem === "function"
    ) {
      window.localStorage.removeItem(OFFLINE_DRAFT_OUTBOX_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors after clearing the memory mirror.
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
      if (parsed?.actorId !== undefined && parsed.actorId !== actorId) {
        clearOfflineDraftOutbox();
      }
      return [];
    }
    return parsed.items.slice(0, OFFLINE_DRAFT_MAX_ITEMS);
  } catch {
    clearOfflineDraftOutbox();
    return [];
  }
}

export function enqueueOfflineDraft(
  actorId: number,
  draft:
    | { id: string; kind: "post"; text: string; circleId?: number | null }
    | { id: string; kind: "comment"; postId: number; text: string }
    | {
        id: string;
        kind: "message";
        conversationId: number;
        text: string;
        replyToMessageId?: number;
      },
  now = Date.now(),
): OfflineDraftItem | null {
  if (!isPositiveSafeId(actorId)) return null;
  const id = draft.id.trim();
  const text = draft.text.trim();
  if (!id || !text || text.length > OFFLINE_DRAFT_MAX_TEXT_LENGTH) return null;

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
      ...(draft.replyToMessageId && isPositiveSafeId(draft.replyToMessageId)
        ? { replyToMessageId: draft.replyToMessageId }
        : {}),
      queuedAt: now,
    };
  }

  const existing = listOfflineDrafts(actorId).filter((item) => item.id !== id);
  if (existing.length >= OFFLINE_DRAFT_MAX_ITEMS) return null;
  const next: StoredOutbox = {
    version: 1,
    actorId,
    items: [...existing, normalized],
  };
  writeStorage(JSON.stringify(next));
  return normalized;
}

export function removeOfflineDraft(actorId: number, draftId: string): boolean {
  if (!isPositiveSafeId(actorId)) return false;
  const existing = listOfflineDrafts(actorId);
  const filtered = existing.filter((item) => item.id !== draftId);
  if (filtered.length === existing.length) return false;
  writeStorage(
    JSON.stringify({
      version: 1,
      actorId,
      items: filtered,
    } satisfies StoredOutbox),
  );
  return true;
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
  const items = listOfflineDrafts(actorId);
  let sent = 0;
  for (const item of items) {
    // Re-check that the actor's outbox was not cleared mid-flush (e.g. by logout).
    if (!listOfflineDrafts(actorId).some((current) => current.id === item.id)) {
      break;
    }
    try {
      await send(item);
      removeOfflineDraft(actorId, item.id);
      sent += 1;
    } catch {
      // Keep failed item in the outbox for the next online flush.
    }
  }
  return { sent, remaining: listOfflineDrafts(actorId).length };
}
