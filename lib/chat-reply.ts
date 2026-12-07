import { useSyncExternalStore } from "react";

/** The message a person has chosen to reply to in a conversation, until they send or cancel. */
export type ChatReplyTarget = {
  id: number;
  authorName: string;
  text: string;
  hasMedia: boolean;
};

const targets = new Map<number, ChatReplyTarget>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function getChatReply(conversationId: number): ChatReplyTarget | null {
  return targets.get(conversationId) ?? null;
}

export function setChatReply(
  conversationId: number,
  target: ChatReplyTarget | null,
): void {
  if (target) targets.set(conversationId, target);
  else if (!targets.delete(conversationId)) return;
  emit();
}

export function clearAllChatReplies(): void {
  if (!targets.size) return;
  targets.clear();
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useChatReply(conversationId: number): ChatReplyTarget | null {
  return useSyncExternalStore(
    subscribe,
    () => getChatReply(conversationId),
    () => null,
  );
}
