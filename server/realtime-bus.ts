import { randomUUID } from "node:crypto";
import { TYPING_TTL_MS } from "../shared/write-operations";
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
    }
  /**
   * Something changed in one live stream the recipient is watching or hosting. Routing metadata
   * only: clients refetch live.chat / live.list through the ordinary authorized queries.
   */
  | { type: "live"; streamId: number; kind: LiveRealtimeKind }
  /** The set of discoverable live streams changed (a stream became ready or ended). */
  | { type: "live_list" };

export const LIVE_REALTIME_KINDS = [
  "chat",
  "chat_removed",
  "reaction",
  "viewers",
  "state",
] as const;
export type LiveRealtimeKind = (typeof LIVE_REALTIME_KINDS)[number];

/**
 * Audience-scoped fan-out. Instead of enumerating every user who might care (a public stream's
 * discovery audience is an entire age space), the publisher sends ONE notification naming the
 * audience, and each API instance intersects it with its own connected subscribers through an
 * authorized query (server/live-realtime-audience.ts). Cost per event is one NOTIFY plus at most
 * one bounded query per instance that holds subscribers, never one row per user in the space.
 */
export type RealtimeAudience =
  /** Host plus active viewer leases; `actorId` hides the event from people who cannot see the actor. */
  | { type: "live_stream"; streamId: number; actorId?: number }
  /** Everyone allowed to discover the stream (visibility, blocks, age space, circle privacy). */
  | { type: "live_discovery"; streamId: number };

type RealtimeAudienceResolver = (
  audience: RealtimeAudience,
  candidateUserIds: readonly number[],
) => Promise<readonly number[]>;

type RealtimeListener = (event: RealtimeEvent) => void;

type RealtimeBroadcast =
  | {
      instanceId: string;
      userId: number;
      event: RealtimeEvent;
    }
  | {
      instanceId: string;
      audience: RealtimeAudience;
      event: RealtimeEvent;
    };

/** In-flight audience resolutions one instance runs before it sheds load to polling. */
export const MAX_AUDIENCE_RESOLUTIONS_IN_FLIGHT = 32;
let audienceResolutionsInFlight = 0;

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

function isPositiveId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isRealtimeEvent(value: unknown): value is RealtimeEvent {
  if (!isPlainObject(value)) return false;
  const event = value;
  if (event.type === "activity") return Object.keys(event).length === 1;
  if (event.type === "live_list") return Object.keys(event).length === 1;
  if (event.type === "live") {
    return (
      hasExactKeys(event, ["type", "streamId", "kind"]) &&
      isPositiveId(event.streamId) &&
      typeof event.kind === "string" &&
      (LIVE_REALTIME_KINDS as readonly string[]).includes(event.kind)
    );
  }
  if (event.type === "typing") {
    return (
      hasExactKeys(event, ["type", "conversationId", "userId", "expiresAt"]) &&
      isPositiveId(event.conversationId) &&
      isPositiveId(event.userId) &&
      Number.isSafeInteger(event.expiresAt) &&
      Number(event.expiresAt) > Date.now() &&
      Number(event.expiresAt) <= Date.now() + TYPING_TTL_MS
    );
  }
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

export function isRealtimeAudience(value: unknown): value is RealtimeAudience {
  if (!isPlainObject(value)) return false;
  if (value.type === "live_discovery") {
    return (
      hasExactKeys(value, ["type", "streamId"]) && isPositiveId(value.streamId)
    );
  }
  if (value.type === "live_stream") {
    return (
      isPositiveId(value.streamId) &&
      (Object.prototype.hasOwnProperty.call(value, "actorId")
        ? hasExactKeys(value, ["type", "streamId", "actorId"]) &&
          isPositiveId(value.actorId)
        : hasExactKeys(value, ["type", "streamId"]))
    );
  }
  return false;
}

/**
 * An audience may only carry the event family it was designed for: a stream audience gets that
 * stream's live events and a discovery audience gets live-list hints. Anything else is dropped,
 * so a malformed or hostile NOTIFY cannot widen who hears about which stream.
 */
export function audienceMatchesEvent(
  audience: RealtimeAudience,
  event: RealtimeEvent,
): boolean {
  if (audience.type === "live_stream") {
    return event.type === "live" && event.streamId === audience.streamId;
  }
  return event.type === "live_list";
}

let audienceResolverOverride: RealtimeAudienceResolver | null = null;

/** Test seam: replaces the database-backed audience resolver. Pass null to restore it. */
export function setRealtimeAudienceResolverForTests(
  resolver: RealtimeAudienceResolver | null,
): void {
  audienceResolverOverride = resolver;
}

async function resolveAudience(
  audience: RealtimeAudience,
  candidates: readonly number[],
): Promise<readonly number[]> {
  if (audienceResolverOverride) {
    return audienceResolverOverride(audience, candidates);
  }
  // Lazy: the resolver pulls in the database/live graph, which the bus must not load eagerly.
  const { resolveLiveRealtimeAudience } =
    await import("./live-realtime-audience");
  return resolveLiveRealtimeAudience(audience, candidates);
}

/**
 * Deliver an audience event to this instance's own subscribers. Only connected users are ever
 * candidates, the resolver decides who of them is authorized, and the result is intersected with
 * the candidates again so a resolver bug cannot deliver to anyone who was not asked about.
 */
function dispatchAudienceLocally(
  audience: RealtimeAudience,
  event: RealtimeEvent,
): void {
  if (!hasSubscribers()) return;
  if (audienceResolutionsInFlight >= MAX_AUDIENCE_RESOLUTIONS_IN_FLIGHT) {
    // Shed load: polling is the correctness fallback for a dropped hint.
    return;
  }
  const candidates = [...listenersByUser.keys()];
  audienceResolutionsInFlight += 1;
  void resolveAudience(audience, candidates)
    .then((recipients) => {
      const allowed = new Set(candidates);
      const delivered = new Set<number>();
      for (const userId of recipients) {
        if (!allowed.has(userId) || delivered.has(userId)) continue;
        delivered.add(userId);
        dispatchRealtime(userId, event);
      }
    })
    .catch(() => undefined)
    .finally(() => {
      audienceResolutionsInFlight -= 1;
    });
}

/** Apply a validated payload received from PostgreSQL on another API instance. */
export function receiveRealtimeBroadcast(value: unknown): void {
  if (!isPlainObject(value)) return;
  const broadcast = value;
  if (
    typeof broadcast.instanceId !== "string" ||
    broadcast.instanceId === instanceId ||
    !isRealtimeEvent(broadcast.event)
  ) {
    return;
  }
  if (Object.prototype.hasOwnProperty.call(broadcast, "audience")) {
    if (
      !hasExactKeys(broadcast, ["instanceId", "audience", "event"]) ||
      !isRealtimeAudience(broadcast.audience) ||
      !audienceMatchesEvent(broadcast.audience, broadcast.event)
    ) {
      return;
    }
    dispatchAudienceLocally(broadcast.audience, broadcast.event);
    return;
  }
  if (!isPositiveId(broadcast.userId)) return;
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

/**
 * Publish to an audience rather than a single user. One NOTIFY reaches every instance; each
 * resolves the audience against only its own connected subscribers.
 */
export function publishRealtimeAudience(
  audience: RealtimeAudience,
  event: RealtimeEvent,
): void {
  if (
    !isRealtimeAudience(audience) ||
    !isRealtimeEvent(event) ||
    !audienceMatchesEvent(audience, event)
  ) {
    return;
  }
  dispatchAudienceLocally(audience, event);
  const payload: RealtimeBroadcast = { instanceId, audience, event };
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
