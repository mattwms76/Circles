import type { ChatRealtimeScope } from "./live-chat-realtime-apply";
export type ActiveChatRealtimeScope = ChatRealtimeScope & {
  credentialGeneration: number;
  conversationId: number;
};
let active: ActiveChatRealtimeScope | null = null;
export function registerActiveChatRealtimeScope(
  scope: ActiveChatRealtimeScope,
): () => void {
  active = scope;
  return () => {
    if (active === scope) active = null;
  };
}
export function currentChatRealtimeScope(
  actorId: number,
  generation: number,
): ActiveChatRealtimeScope | null {
  return active?.actorId === actorId &&
    active.credentialGeneration === generation &&
    active.isCurrent()
    ? active
    : null;
}
