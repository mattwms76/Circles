import { useEffect } from "react";
import { readReceiptRetryDelayMs } from "@/lib/message-composition";
import { isCurrentMessageCompositionOperation } from "@/lib/batch2-message-accessibility";
import { isExplicitChatEditorAuthorityError } from "../../lib/chat-editor-state";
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
    | "readReceipt"
    | "receiptRetryTimer"
    | "scroll"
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
    readReceipt,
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
    const scope = `${userId}:${conversationId}`;
    let state = readReceipt.current;
    if (state.scope !== scope) {
      state = {
        scope,
        acknowledgedThrough: 0,
        targetMessageId: newestDeliveredMessageId,
        failedAttempts: 0,
        inFlight: false,
      };
      readReceipt.current = state;
    } else if (newestDeliveredMessageId > state.targetMessageId) {
      // A new delivered message is a new acknowledgement target. Do not let a
      // previous terminal failure suppress its bounded retry budget.
      state.targetMessageId = newestDeliveredMessageId;
      state.failedAttempts = 0;
    }
    if (state.acknowledgedThrough >= state.targetMessageId) return;

    let disposed = false;
    const acknowledgeLatest = async () => {
      if (
        disposed ||
        state.scope !== scope ||
        state.inFlight ||
        state.acknowledgedThrough >= state.targetMessageId
      ) {
        return;
      }
      const throughMessageId = state.targetMessageId;
      state.inFlight = true;
      try {
        await markRead({ conversationId, throughMessageId });
        if (state.scope !== scope) return;
        state.acknowledgedThrough = Math.max(
          state.acknowledgedThrough,
          throughMessageId,
        );
        state.failedAttempts = 0;
      } catch (error) {
        if (isExplicitChatEditorAuthorityError(error)) {
          lockChatAuthority();
          return;
        }
        if (state.scope !== scope || state.targetMessageId !== throughMessageId)
          return;
        state.failedAttempts += 1;
        const retryDelay = readReceiptRetryDelayMs(state.failedAttempts);
        if (retryDelay !== null && !disposed) {
          receiptRetryTimer.current = setTimeout(() => {
            receiptRetryTimer.current = null;
            void acknowledgeLatest();
          }, retryDelay);
        }
      } finally {
        if (state.scope === scope) state.inFlight = false;
      }
    };
    void acknowledgeLatest();
    return () => {
      disposed = true;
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
    readReceipt,
    receiptRetryTimer,
  ]);
  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: true });
  }, [newestDeliveredMessageId, scroll]);

  return { conversationUnavailable, sendDisabled };
}
