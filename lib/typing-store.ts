/**
 * Who is composing in which conversation, kept only in memory. Typing hints are ephemeral by
 * design (see server/social-messages-thread.ts): each carries an expiry, nothing is stored, and a
 * stale entry simply stops counting.
 */
const expiries = new Map<string, number>();
const listeners = new Set<() => void>();

function keyFor(conversationId: number, userId: number): string {
  return `${conversationId}:${userId}`;
}

export function recordTyping(
  conversationId: number,
  userId: number,
  expiresAt: number,
): void {
  expiries.set(keyFor(conversationId, userId), expiresAt);
  listeners.forEach((listener) => listener());
}

/** How many other people are composing in this conversation right now. */
export function typingCount(
  conversationId: number,
  now: number = Date.now(),
): number {
  let count = 0;
  const prefix = `${conversationId}:`;
  for (const [key, expiresAt] of expiries) {
    if (expiresAt <= now) {
      expiries.delete(key);
    } else if (key.startsWith(prefix)) {
      count += 1;
    }
  }
  return count;
}

export function subscribeTyping(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetTypingForTests(): void {
  expiries.clear();
  listeners.clear();
}
