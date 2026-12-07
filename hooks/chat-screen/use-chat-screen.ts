import { useChatBase } from "./use-chat-base";
import { useChatData } from "./use-chat-data";
import { useChatAuthority } from "./use-chat-authority";
import { useChatEffects } from "./use-chat-effects";
import { useChatActions } from "./use-chat-actions";
import { useTypingBroadcast } from "./use-typing-broadcast";
import type { ChatScreenInstanceProps } from "./shared";

export function useChatScreen(props: ChatScreenInstanceProps) {
  const g0 = useChatBase(props);
  const g1 = useChatData(g0);
  const g2 = useChatAuthority({ ...g0, ...g1 });
  const g3 = useChatEffects({ ...g0, ...g1, ...g2 });
  const g4 = useChatActions({ ...g0, ...g1, ...g2 });
  useTypingBroadcast({
    conversationId: g0.conversationId,
    text: g0.text,
    enabled: g0.canLoadProtectedChat && !g2.chatAuthorityLocked,
    send: (conversationId) =>
      g1.utils.client.social.typing.mutate({ conversationId }),
  });
  return { ...g0, ...g1, ...g2, ...g3, ...g4 };
}

export type ChatScreenModel = ReturnType<typeof useChatScreen>;
