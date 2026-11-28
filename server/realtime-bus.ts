/**
 * In-process realtime fan-out for the API server. Events are a latency optimization only:
 * clients keep their polling fallback, so a missed event (multi-instance deployment, a
 * reconnect gap, a native client without streaming fetch) costs freshness, never data.
 * Events carry only routing metadata (no message body); clients patch caches or refetch.
 */

export type RealtimeEvent =
  | { type: "activity" }
  | { type: "message"; conversationId: number; messageId: number }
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

const listenersByUser = new Map<number, Set<RealtimeListener>>();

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
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) listenersByUser.delete(userId);
  };
}

export function publishRealtime(userId: number, event: RealtimeEvent): void {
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

export function realtimeSubscriberCount(userId: number): number {
  return listenersByUser.get(userId)?.size ?? 0;
}
