import * as ImagePicker from "expo-image-picker";
import { assetBase64, supportedMime } from "@/lib/media";
import { createMessageCompositionRetryId } from "@/lib/message-composition";
import { isCurrentMessageCompositionOperation } from "@/lib/batch2-message-accessibility";
import {
  isDefinitiveMessageApplicationError,
  MAX_MESSAGE_TEXT_LENGTH,
  messageTextIsWithinLimit,
} from "@/lib/messaging-state";
import { isExplicitChatEditorAuthorityError } from "../../lib/chat-editor-state";
import type { useChatBase } from "./use-chat-base";
import type { useChatData } from "./use-chat-data";
import type { useChatAuthority } from "./use-chat-authority";
import { getConnectivity } from "../../lib/connectivity";
import { enqueueOfflineDraft } from "../../lib/offline-draft-outbox";
import { getChatReply, setChatReply } from "../../lib/chat-reply";
import { formatNumber, t } from "../../lib/i18n";

export function useChatActions(
  ctx: Pick<
    ReturnType<typeof useChatBase>,
    | "activeCompositionOperation"
    | "asset"
    | "canLoadProtectedChat"
    | "compositionRetryId"
    | "compositionRetryScope"
    | "conversationId"
    | "deliveryUncertain"
    | "hasSendableMessage"
    | "notify"
    | "sendFlight"
    | "setAsset"
    | "setSendingMedia"
    | "setText"
    | "setUncertainDeliveryOperation"
    | "text"
    | "transcriptAnchor"
    | "uploadedMediaUrl"
    | "user"
  > &
    Pick<
      ReturnType<typeof useChatData>,
      "isFetchingEarlierMessages" | "messages" | "send" | "upload" | "utils"
    > &
    Pick<
      ReturnType<typeof useChatAuthority>,
      "chatAuthorityLocked" | "lockChatAuthority"
    >,
) {
  const {
    activeCompositionOperation,
    asset,
    canLoadProtectedChat,
    chatAuthorityLocked,
    compositionRetryId,
    compositionRetryScope,
    conversationId,
    deliveryUncertain,
    hasSendableMessage,
    isFetchingEarlierMessages,
    lockChatAuthority,
    messages,
    notify,
    send,
    sendFlight,
    setAsset,
    setSendingMedia,
    setText,
    setUncertainDeliveryOperation,
    text,
    transcriptAnchor,
    upload,
    uploadedMediaUrl,
    user,
    utils,
  } = ctx;
  function loadEarlierMessages() {
    if (!chatAuthorityLocked && !isFetchingEarlierMessages) {
      void messages.fetchNextPage();
    }
  }
  async function selectMedia() {
    if (
      chatAuthorityLocked ||
      deliveryUncertain ||
      sendFlight.current.isActive
    ) {
      return;
    }
    const selectionOperation = activeCompositionOperation.current;
    if (!selectionOperation) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        quality: 0.7,
        base64: true,
      });
      if (
        !result.canceled &&
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          selectionOperation,
        )
      ) {
        compositionRetryId.current = null;
        uploadedMediaUrl.current = null;
        compositionRetryScope.current = selectionOperation.scope;
        setAsset(result.assets[0]);
      }
    } catch {
      if (
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          selectionOperation,
        )
      ) {
        notify(t("chat.yourPhotoLibraryCouldNotOpen"), "error");
      }
    }
  }
  // Dropping the draft attachment also drops its upload and retry identity.
  function removeAttachment() {
    uploadedMediaUrl.current = null;
    compositionRetryId.current = null;
    compositionRetryScope.current = null;
    setAsset(null);
  }
  async function sendMessage() {
    if (
      chatAuthorityLocked ||
      !user ||
      !canLoadProtectedChat ||
      !hasSendableMessage
    ) {
      return;
    }
    if (!messageTextIsWithinLimit(text)) {
      notify(
        t("chat.messagesCanBeUpToCharacters", {
          MAX_MESSAGE_TEXT_LENGTH: formatNumber(MAX_MESSAGE_TEXT_LENGTH),
        }),
        "error",
      );
      return;
    }
    const operation = activeCompositionOperation.current;
    if (!operation || !sendFlight.current.start(operation)) return;
    setSendingMedia(true);
    let sendWasAttempted = false;
    try {
      if (compositionRetryScope.current !== operation.scope) {
        compositionRetryId.current = null;
        uploadedMediaUrl.current = null;
        compositionRetryScope.current = operation.scope;
      }
      const clientMessageId =
        compositionRetryId.current ?? createMessageCompositionRetryId();
      compositionRetryId.current = clientMessageId;
      let media = uploadedMediaUrl.current ?? undefined;
      // Offline and text-only: keep the message and send it when the connection returns.
      // The retry id doubles as the idempotency key, so a replay cannot post it twice.
      if (
        !asset &&
        !media &&
        user &&
        getConnectivity() === "offline" &&
        enqueueOfflineDraft(user.id, {
          id: clientMessageId,
          kind: "message",
          conversationId,
          text: text.trim(),
          replyToMessageId: getChatReply(conversationId)?.id,
        })
      ) {
        compositionRetryId.current = null;
        compositionRetryScope.current = null;
        setText("");
        setChatReply(conversationId, null);
        notify(t("chat.savedWillSendWhenYoureBack"));
        return;
      }
      if (asset && !media) {
        const base64 = await assetBase64(asset);
        if (
          !isCurrentMessageCompositionOperation(
            activeCompositionOperation.current,
            operation,
          )
        ) {
          return;
        }
        media = (
          await upload.mutateAsync({
            base64,
            mimeType: supportedMime(asset),
          })
        ).url;
        if (
          !isCurrentMessageCompositionOperation(
            activeCompositionOperation.current,
            operation,
          )
        ) {
          return;
        }
        uploadedMediaUrl.current = media;
      }
      // `clientMessageId` is deliberately retained through an ambiguous
      // transport failure. The coordinated server contract deduplicates this
      // sender/conversation operation and returns its settled message.
      const messageInput = {
        conversationId,
        text: text.trim(),
        media,
        clientMessageId,
        replyToMessageId: getChatReply(conversationId)?.id,
      };
      sendWasAttempted = true;
      await send.mutateAsync(messageInput);
      transcriptAnchor.current.pinNext();
      if (
        !isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          operation,
        )
      ) {
        return;
      }
      compositionRetryId.current = null;
      uploadedMediaUrl.current = null;
      compositionRetryScope.current = null;
      setUncertainDeliveryOperation(null);
      setText("");
      setAsset(null);
      setChatReply(conversationId, null);
      void messages.refetch();
      void utils.social.conversations.invalidate();
      void utils.social.conversationsPage.invalidate();
    } catch (error) {
      if (
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          operation,
        ) &&
        isExplicitChatEditorAuthorityError(error)
      ) {
        lockChatAuthority();
        return;
      }
      if (
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          operation,
        )
      ) {
        if (sendWasAttempted && isDefinitiveMessageApplicationError(error)) {
          compositionRetryId.current = null;
          setUncertainDeliveryOperation(null);
          notify(t("chat.thisMessageWasNotSentUpdate"), "error");
        } else if (sendWasAttempted) {
          setUncertainDeliveryOperation(operation);
          notify(t("chat.weCouldntConfirmThisMessageRetry"), "error");
        } else {
          notify(t("chat.weCouldntPrepareThisAttachmentTry"), "error");
        }
      }
    } finally {
      sendFlight.current.finish(operation);
      if (
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          operation,
        )
      ) {
        setSendingMedia(false);
      }
    }
  }

  return { loadEarlierMessages, removeAttachment, selectMedia, sendMessage };
}
