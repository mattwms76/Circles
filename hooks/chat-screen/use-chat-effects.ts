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
    conversationId,
    hasOlderPageError,
    hasSendableMessage,
    lockChatAuthority,
    markRead,
    messagesError,
    newestDeliveredMessageId,
    readReceiptCoordinator,
    receiptRetryTimer,
    scroll,
    send,
    sendingMedia,
    userId,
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
    if (chatAuthorityLocked || !userId || !newestDeliveredMessageId) return;
    const coordinator = readReceiptCoordinator.current;
    if (!coordinator) return;
    // The coordinator owns the acknowledgement state (and the mid-flight race:
    // a target that advances while a mark-read is awaiting its response is
    // picked up when that request settles); see lib/read-receipt-coordinator.
    coordinator.sync(`${userId}:${conversationId}`, newestDeliveredMessageId, {
      conversationId,
      markRead,
      onAuthorityLoss: lockChatAuthority,
    });
    return () => {
      coordinator.dispose();
      if (receiptRetryTimer.current) {
        clearTimeout(receiptRetryTimer.current);
        receiptRetryTimer.current = null;
      }
    };
  }, [
    chatAuthorityLocked,
    conversationId,
    lockChatAuthority,
    markRead,
    newestDeliveredMessageId,
    userId,
    readReceiptCoordinator,
    receiptRetryTimer,
  ]);
  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: true });
  }, [newestDeliveredMessageId, scroll]);

  return { conversationUnavailable, sendDisabled };
}
