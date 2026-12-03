import type { RealtimeEvent } from "../server/realtime-bus";

/**
 * Realtime-driven chat thread refresh. The open chat screen registers its
 * conversation here so the app-level realtime stream (one SSE connection per
 * user, see lib/realtime-client.ts) can refresh the thread that is actually on
 * screen instead of guessing. This is a plain registry, not React state: the
 * stream's event handler reads it at event time, and only the registered
 * screen re-renders through its own query invalidations.
 *
 * Thread polling stays as the fallback everywhere: the stream only gates how
 * fast the fallback polls. Native never opens the stream (no streaming fetch),
 * so it keeps the active poll interval exactly as before.
 */

export const CHAT_THREAD_ACTIVE_POLL_MS = 2000;
export const CHAT_THREAD_STREAMING_BACKOFF_MS = 30_000;

let activeConversationId: number | null = null;

export function setActiveChatConversation(conversationId: number | null): void {
  activeConversationId = conversationId;
}

export function activeChatConversationId(): number | null {
  return activeConversationId;
}

export function shouldRefreshActiveChatThread(
  event: RealtimeEvent,
  active: number | null,
): boolean {
  return (
    event.type === "message" &&
    active !== null &&
    event.conversationId === active
  );
}

/**
 * Poll cadence for the open thread: the fast 2s poll while the realtime stream
 * is down or unavailable, a slow backstop while it is live (the stream is
 * in-process and push-driven; the backstop only covers a silent gap between a
 * dropped stream and its health signal).
 */
export function chatThreadRefetchIntervalMs(
  realtimeStreamHealthy: boolean,
): number {
  return realtimeStreamHealthy
    ? CHAT_THREAD_STREAMING_BACKOFF_MS
    : CHAT_THREAD_ACTIVE_POLL_MS;
}
