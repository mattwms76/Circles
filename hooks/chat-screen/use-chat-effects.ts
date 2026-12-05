import { useEffect } from "react";
import { isCurrentMessageCompositionOperation } from "@/lib/batch2-message-accessibility";
import type { useChatBase } from "./use-chat-base";
import type { useChatData } from "./use-chat-data";
import type { useChatAuthority } from "./use-chat-authority";

export function useChatEffects(
  ctx: Pick<
    ReturnType<typeof useChatBase>,
    | "activeCompositionOperation"
    | "compositionGeneration"
    | "compositionScope"
    | "conversationId"
    | "hasSendableMessage"
    | "readReceiptCoordinator"
    | "receiptRetryTimer"
    | "scroll"
    | "transcriptAnchor"
    | "sendingMedia"
  > &
    Pick<
      ReturnType<typeof useChatData>,
      | "hasOlderPageError"
      | "markRead"
      | "messagesError"
      | "newestDeliveredMessageId"
      | "send"
      | "userId"
    > &
    Pick<
      ReturnType<typeof useChatAuthority>,
      "chatAuthorityLocked" | "lockChatAuthority"
    >,
) {
  const {
    activeCompositionOperation,
    chatAuthorityLocked,
    compositionGeneration,
    compositionScope,
    hasOlderPageError,
    hasSendableMessage,
    messagesError,
    newestDeliveredMessageId,
    scroll,
    send,
    sendingMedia,
  } = ctx;
  const conversationUnavailable = !!messagesError && !hasOlderPageError;
  const sendDisabled =
    chatAuthorityLocked ||
    !hasSendableMessage ||
    send.isPending ||
    sendingMedia;
  useEffect(() => {
    if (chatAuthorityLocked) return;
    const operation = {
      scope: compositionScope,
      generation: compositionGeneration.current + 1,
    };
    compositionGeneration.current = operation.generation;
    activeCompositionOperation.current = operation;

    return () => {
      if (
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          operation,
        )
      ) {
        activeCompositionOperation.current = null;
      }
    };
  }, [
    chatAuthorityLocked,
    compositionScope,
    activeCompositionOperation,
    compositionGeneration,
  ]);
  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: true });
  }, [newestDeliveredMessageId, scroll]);

  return { conversationUnavailable, sendDisabled };
}
