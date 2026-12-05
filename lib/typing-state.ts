import { isPositiveSafeId } from "../shared/guards";
import {
  TYPING_THROTTLE_MS,
  TYPING_TTL_MS,
  type TypingHint,
} from "../shared/write-operations";

export type TypingScope = {
  actorId: number;
  credentialGeneration: number;
  conversationId: number;
};
/** Caller clears on foreground loss, route/account/authority changes; no draft text or offline queue. */
export function createTypingState(
  scope: TypingScope,
  current: () => TypingScope | null,
) {
  const composing = new Map<number, number>();
  let valid = true;
  let lastProducedAt = -Infinity;
  const isCurrent = () => {
    const value = current();
    return (
      valid &&
      value?.actorId === scope.actorId &&
      value.credentialGeneration === scope.credentialGeneration &&
      value.conversationId === scope.conversationId
    );
  };
  return {
    receive(event: TypingHint, now = Date.now()): boolean {
      if (!isCurrent()) {
        composing.clear();
        return false;
      }
      if (
        event.conversationId !== scope.conversationId ||
        event.userId === scope.actorId ||
        !isPositiveSafeId(event.userId) ||
        !Number.isSafeInteger(event.expiresAt) ||
        event.expiresAt <= now ||
        event.expiresAt > now + TYPING_TTL_MS
      )
        return false;
      // Bounded ephemeral memory even if a malformed peer enumerates actor IDs.
      if (composing.size >= 100 && !composing.has(event.userId))
        composing.delete(composing.keys().next().value!);
      composing.set(event.userId, event.expiresAt);
      return true;
    },
    active(now = Date.now()): number[] {
      if (!isCurrent()) composing.clear();
      for (const [id, expiresAt] of composing)
        if (expiresAt <= now) composing.delete(id);
      return [...composing.keys()];
    },
    shouldProduce(text: string, now = Date.now()): boolean {
      if (
        !isCurrent() ||
        !text.trim() ||
        now - lastProducedAt < TYPING_THROTTLE_MS
      )
        return false;
      lastProducedAt = now;
      return true;
    },
    clear() {
      composing.clear();
      lastProducedAt = -Infinity;
    },
    invalidate() {
      valid = false;
      composing.clear();
    },
  };
}
