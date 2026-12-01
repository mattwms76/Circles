import { randomUUID } from "node:crypto";
import type { Notification, PoolClient } from "pg";
import { registerDatabaseShutdownHook } from "./database-shutdown-hooks";

/**
 * Realtime fan-out uses PostgreSQL LISTEN/NOTIFY across API instances and a local
 * subscriber map for low-latency delivery on the publishing instance. Events carry
 * only routing metadata (no message body); clients patch caches or refetch through
 * authorized queries. Polling remains the correctness fallback across disconnects
 * or notification delivery failures.
 */
export type RealtimeEvent =
  | { type: "activity" }
  // Older instances publish conversation-only invalidations during rolling upgrades.
  | { type: "message"; conversationId: number; messageId?: number }
  /**
   * Ephemeral: someone is composing in a conversation you are in. Deliberately not persisted —
   * typing state has no value once it is stale, and a table would take a write per keystroke.
   * Carries only who and where, never any draft text.
   */
  | {
      type: "typing";
      conversationId: number;
      userId: number;
      expiresAt: number;
    };

type RealtimeListener = (event: RealtimeEvent) => void;

type RealtimeBroadcast = {
  instanceId: string;
  userId: number;
  event: RealtimeEvent;
};

const CHANNEL = "circles_realtime_events";
const instanceId = randomUUID();
const listenersByUser = new Map<number, Set<RealtimeListener>>();
let databaseListener: PoolClient | null = null;
const listenerFailureHandlers = new WeakMap<PoolClient, () => void>();
let connecting: Promise<void> | null = null;
let retryTimer: NodeJS.Timeout | null = null;
let retryDelayMs = 1_000;
let shuttingDown = false;

async function getRealtimeDatabase() {
  try {
    const databaseModule = await import("./require-db");
    return await databaseModule.requireDb();
  } catch {
    return null;
  }
}

function dispatchRealtime(userId: number, event: RealtimeEvent): void {
  const listeners = listenersByUser.get(userId);
  if (!listeners) return;
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch {
      // A broken subscriber never blocks the mutation that published the event.
    }
  }
}

function hasSubscribers(): boolean {
  return listenersByUser.size > 0;
}

function isRealtimeEvent(value: unknown): value is RealtimeEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const event = value as Record<string, unknown>;
  if (event.type === "activity") return Object.keys(event).length === 1;
  return (
    event.type === "message" &&
    Number.isSafeInteger(event.conversationId) &&
    Number(event.conversationId) > 0 &&
    (Object.prototype.hasOwnProperty.call(event, "messageId")
      ? Number.isSafeInteger(event.messageId) &&
        Number(event.messageId) > 0 &&
        Object.keys(event).length === 3
      : Object.keys(event).length === 2)
  );
}

/** Apply a validated payload received from PostgreSQL on another API instance. */
export function receiveRealtimeBroadcast(value: unknown): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const broadcast = value as Partial<RealtimeBroadcast>;
  if (
    typeof broadcast.instanceId !== "string" ||
    broadcast.instanceId === instanceId ||
    !Number.isSafeInteger(broadcast.userId) ||
    Number(broadcast.userId) < 1 ||
    !isRealtimeEvent(broadcast.event)
  ) {
    return;
  }
  dispatchRealtime(Number(broadcast.userId), broadcast.event);
}

function receiveNotification(notification: Notification): void {
  if (notification.channel !== CHANNEL || !notification.payload) return;
  try {
    receiveRealtimeBroadcast(JSON.parse(notification.payload));
  } catch {
    // Ignore malformed or truncated notifications; clients will poll for changes.
  }
}

function cancelRetry(): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

function scheduleReconnect(): void {
  if (shuttingDown || !hasSubscribers() || retryTimer) return;
  const delay = retryDelayMs;
  retryDelayMs = Math.min(retryDelayMs * 2, 30_000);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void ensureDatabaseListener();
  }, delay);
  retryTimer.unref?.();
}

function loseDatabaseListener(client: PoolClient): void {
  if (databaseListener !== client) return;
  databaseListener = null;
  client.removeListener("notification", receiveNotification);
  const onFailure = listenerFailureHandlers.get(client);
  if (onFailure) {
    client.removeListener("error", onFailure);
    client.removeListener("end", onFailure);
  }
  // On an error the guarded runtime client may already have retired itself.
  try {
    client.release(true);
  } catch {
    // The pool/client owns cleanup after a terminal socket error.
  }
  scheduleReconnect();
}

async function ensureDatabaseListener(): Promise<void> {
  if (shuttingDown || !hasSubscribers() || databaseListener || connecting) {
    return connecting ?? Promise.resolve();
  }

  connecting = (async () => {
    let client: PoolClient | undefined;
    try {
      const db = await getRealtimeDatabase();
      if (!db) throw new Error("database unavailable");
      client = await db.$client.connect();
      client.on("notification", receiveNotification);
      await client.query(`LISTEN ${CHANNEL}`);
      if (shuttingDown || !hasSubscribers()) {
        client.removeListener("notification", receiveNotification);
        client.release();
        return;
      }
      const onFailure = () => loseDatabaseListener(client!);
      listenerFailureHandlers.set(client, onFailure);
      client.on("error", onFailure);
      client.on("end", onFailure);
      databaseListener = client;
      retryDelayMs = 1_000;
      cancelRetry();
    } catch {
      if (client) {
        client.removeListener("notification", receiveNotification);
        const onFailure = listenerFailureHandlers.get(client);
        if (onFailure) {
          client.removeListener("error", onFailure);
          client.removeListener("end", onFailure);
        }
        try {
          client.release(true);
        } catch {
          // Initialization failures retire the connection where required.
        }
      }
      scheduleReconnect();
    }
  })().finally(() => {
    connecting = null;
  });
  return connecting;
}

export function subscribeRealtime(
  userId: number,
  listener: RealtimeListener,
): () => void {
  let listeners = listenersByUser.get(userId);
  if (!listeners) {
    listeners = new Set();
    listenersByUser.set(userId, listeners);
  }
  listeners.add(listener);
  void ensureDatabaseListener();
  return () => {
    listeners?.delete(listener);
    if (listeners?.size === 0) listenersByUser.delete(userId);
    if (!hasSubscribers()) {
      cancelRetry();
      const client = databaseListener;
      if (client) {
        databaseListener = null;
        client.removeListener("notification", receiveNotification);
        const onFailure = listenerFailureHandlers.get(client);
        if (onFailure) {
          client.removeListener("error", onFailure);
          client.removeListener("end", onFailure);
        }
        client.release();
      }
    }
  };
}

export function publishRealtime(userId: number, event: RealtimeEvent): void {
  if (!Number.isSafeInteger(userId) || userId < 1 || !isRealtimeEvent(event)) {
    return;
  }
  dispatchRealtime(userId, event);

  // Local subscribers already received the event. PostgreSQL provides cross-instance
  // delivery; sender IDs prevent the LISTEN connection from echoing it locally twice.
  const payload: RealtimeBroadcast = { instanceId, userId, event };
  void getRealtimeDatabase()
    .then((db) =>
      db?.$client.query("SELECT pg_catalog.pg_notify($1, $2)", [
        CHANNEL,
        JSON.stringify(payload),
      ]),
    )
    .catch(() => undefined);
}

export function realtimeSubscriberCount(userId: number): number {
  return listenersByUser.get(userId)?.size ?? 0;
}

async function stopRealtimeNotifications(): Promise<void> {
  shuttingDown = true;
  cancelRetry();
  if (connecting) await connecting;
  const client = databaseListener;
  databaseListener = null;
  if (!client) return;
  client.removeListener("notification", receiveNotification);
  const onFailure = listenerFailureHandlers.get(client);
  if (onFailure) {
    client.removeListener("error", onFailure);
    client.removeListener("end", onFailure);
  }
  client.release();
}

registerDatabaseShutdownHook(stopRealtimeNotifications);
