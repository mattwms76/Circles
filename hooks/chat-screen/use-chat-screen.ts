import { useChatBase } from "./use-chat-base";
import { useChatData } from "./use-chat-data";
import { useChatAuthority } from "./use-chat-authority";
import { useChatEffects } from "./use-chat-effects";
import { useChatDelivery } from "./use-chat-delivery";
import { useChatActions } from "./use-chat-actions";
import type { ChatScreenInstanceProps } from "./shared";

export function useChatScreen(props: ChatScreenInstanceProps) {
  const g0 = useChatBase(props);
  const g1 = useChatData(g0);
  const g2 = useChatAuthority({ ...g0, ...g1 });
  const g3 = useChatEffects({ ...g0, ...g1, ...g2 });
  const delivery = useChatDelivery({ ...g0, ...g1, ...g2 });
  const g4 = useChatActions({ ...g0, ...g1, ...g2, ...delivery });
  return {
    ...g0,
    ...g1,
    ...g2,
    ...g3,
    ...delivery,
    ...g4,
    sendDisabled:
      g3.sendDisabled ||
      (!delivery.chatWriteAuthority && !g0.deliveryUncertain),
  };
}

export type ChatScreenModel = ReturnType<typeof useChatScreen>;
