import { useCallback, useLayoutEffect } from "react";
import { createChatEditorAuthorityLatch } from "../../lib/chat-editor-state";
import type { useChatBase } from "./use-chat-base";
import type { useChatData } from "./use-chat-data";

export function useChatAuthority(
  ctx: Pick<
    ReturnType<typeof useChatBase>,
    | "activeCompositionOperation"
    | "chatAuthorityLockScope"
    | "compositionRetryId"
    | "compositionRetryScope"
    | "conversationMetadata"
    | "readReceiptCoordinator"
    | "receiptRetryTimer"
    | "setAsset"
    | "setChatAuthorityLatch"
    | "setSendingMedia"
    | "setText"
    | "setUncertainDeliveryOperation"
    | "uploadedMediaUrl"
  > &
    Pick<
      ReturnType<typeof useChatData>,
      | "activeChatAuthorityLatch"
      | "chatAuthorityScope"
      | "explicitChatAuthorityLoss"
      | "messages"
      | "pendingChatAuthorityLatch"
      | "releaseChatAuthorityLatch"
    >,
) {
  const {
    activeChatAuthorityLatch,
    activeCompositionOperation,
    chatAuthorityLockScope,
    chatAuthorityScope,
    compositionRetryId,
    compositionRetryScope,
    conversationMetadata,
    explicitChatAuthorityLoss,
    messages,
    pendingChatAuthorityLatch,
    readReceiptCoordinator,
    receiptRetryTimer,
    releaseChatAuthorityLatch,
    setAsset,
    setChatAuthorityLatch,
    setSendingMedia,
    setText,
    setUncertainDeliveryOperation,
    uploadedMediaUrl,
  } = ctx;
  if (explicitChatAuthorityLoss && activeChatAuthorityLatch === null) {
    // React restarts this render with the latch and clean draft state before
    // committing descendants, so a structured denial has no permissive frame.
    setChatAuthorityLatch(pendingChatAuthorityLatch);
    setText("");
    setAsset(null);
    setSendingMedia(false);
    setUncertainDeliveryOperation(null);
  }
  if (releaseChatAuthorityLatch) {
    // The latch can only leave render state after both newer, authorized query
    // generations are present. Ref cleanup/re-activation happens on commit.
    setChatAuthorityLatch(null);
  }
  const chatAuthorityLocked =
    explicitChatAuthorityLoss ||
    (!!pendingChatAuthorityLatch && !releaseChatAuthorityLatch);
  const clearLockedChatOperations = useCallback(() => {
    if (chatAuthorityLockScope.current === chatAuthorityScope) return;

    chatAuthorityLockScope.current = chatAuthorityScope;
    if (receiptRetryTimer.current) {
      clearTimeout(receiptRetryTimer.current);
      receiptRetryTimer.current = null;
    }
    // Forgets the conversation's acknowledgement progress the same way the
    // pre-coordinator inline state reset did.
    readReceiptCoordinator.current?.reset();
    compositionRetryId.current = null;
    uploadedMediaUrl.current = null;
    compositionRetryScope.current = null;
    activeCompositionOperation.current = null;
  }, [
    chatAuthorityScope,
    activeCompositionOperation,
    chatAuthorityLockScope,
    compositionRetryId,
    compositionRetryScope,
    readReceiptCoordinator,
    receiptRetryTimer,
    uploadedMediaUrl,
  ]);
  const lockChatAuthority = useCallback(() => {
    clearLockedChatOperations();
    setText("");
    setAsset(null);
    setSendingMedia(false);
    setUncertainDeliveryOperation(null);
    setChatAuthorityLatch((current) =>
      current?.scope === chatAuthorityScope
        ? current
        : createChatEditorAuthorityLatch({
            scope: chatAuthorityScope,
            messagesDataUpdatedAt: messages.dataUpdatedAt,
            metadataDataUpdatedAt: conversationMetadata.dataUpdatedAt,
          }),
    );
  }, [
    chatAuthorityScope,
    clearLockedChatOperations,
    conversationMetadata.dataUpdatedAt,
    messages.dataUpdatedAt,
    setAsset,
    setChatAuthorityLatch,
    setSendingMedia,
    setText,
    setUncertainDeliveryOperation,
  ]);
  useLayoutEffect(() => {
    if (chatAuthorityLocked) {
      clearLockedChatOperations();
      return;
    }
    chatAuthorityLockScope.current = null;
  }, [chatAuthorityLocked, clearLockedChatOperations, chatAuthorityLockScope]);

  return { chatAuthorityLocked, lockChatAuthority };
}
