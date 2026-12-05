import { offlineText } from "../../lib/text-outbox-copy";
import { useRef, useState } from "react";
import type { MessageCompositionOperation } from "../../lib/batch2-message-accessibility";
import type { OutboxActor } from "../../lib/text-outbox";
import * as ImagePicker from "expo-image-picker";
import { assetBase64, supportedMime } from "@/lib/media";
import { isCurrentMessageCompositionOperation } from "@/lib/batch2-message-accessibility";
import {
  MAX_MESSAGE_TEXT_LENGTH,
  messageTextIsWithinLimit,
} from "@/lib/messaging-state";
import { isExplicitChatEditorAuthorityError } from "../../lib/chat-editor-state";
import {
  createReceiptWriteController,
  createTextReplayAdapter,
  operationIdOf,
  textPayloadOf,
} from "../../lib/receipt-write-client";
import { useTextOutbox } from "../text-outbox-context";
import type { useChatBase } from "./use-chat-base";
import type { useChatData } from "./use-chat-data";
import type { useChatAuthority } from "./use-chat-authority";
import type { useChatDelivery } from "./use-chat-delivery";
import { formatNumber, t } from "../../lib/i18n";

export function useChatActions(
  ctx: Pick<
    ReturnType<typeof useChatBase>,
    | "activeCompositionOperation"
    | "asset"
    | "canLoadProtectedChat"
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
    | "scroll"
    | "uploadedMediaUrl"
    | "user"
  > &
    Pick<
      ReturnType<typeof useChatData>,
      "isFetchingEarlierMessages" | "messages" | "upload" | "utils"
    > &
    Pick<
      ReturnType<typeof useChatAuthority>,
      "chatAuthorityLocked" | "lockChatAuthority"
    > &
    Pick<
      ReturnType<typeof useChatDelivery>,
      "chatWriteAuthority" | "writeActor"
    >,
) {
  const {
    activeCompositionOperation,
    asset,
    canLoadProtectedChat,
    chatAuthorityLocked,
    chatWriteAuthority,
    conversationId,
    deliveryUncertain,
    hasSendableMessage,
    isFetchingEarlierMessages,
    lockChatAuthority,
    messages,
    notify,
    sendFlight,
    setAsset,
    setSendingMedia,
    setText,
    setUncertainDeliveryOperation,
    text,
    transcriptAnchor,
    scroll,
    upload,
    uploadedMediaUrl,
    user,
    utils,
    writeActor,
  } = ctx;
  const [writer] = useState(createReceiptWriteController);
  // Presentation of the existing single flight, not a second delivery/queue state.
  const [sendingStage, setSendingStage] = useState<
    "preparing" | "uploading" | "sending" | null
  >(null);
  const outbox = useTextOutbox();
  const submitted = useRef<{
    operation: MessageCompositionOperation;
    actor: OutboxActor;
  } | null>(null);
  const [receiptPending, setReceiptPending] = useState(false);
  function loadEarlierMessages() {
    if (!chatAuthorityLocked && !isFetchingEarlierMessages) {
      transcriptAnchor.current.holdPosition();
      void messages.fetchNextPage();
    }
  }
  async function selectMedia() {
    if (chatAuthorityLocked || deliveryUncertain || sendFlight.current.isActive)
      return;
    const operation = activeCompositionOperation.current;
    const actor = writeActor.capture();
    if (!operation || !actor) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        quality: 0.7,
        base64: true,
      });
      if (
        !result.canceled &&
        writeActor.isCurrent(actor) &&
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          operation,
        )
      ) {
        uploadedMediaUrl.current = null;
        setAsset(result.assets[0]);
      }
    } catch {
      if (
        writeActor.isCurrent(actor) &&
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          operation,
        )
      )
        notify(t("chat.yourPhotoLibraryCouldNotOpen"), "error");
    }
  }
  function removeAttachment() {
    if (writer.current() || sendFlight.current.isActive) return;
    uploadedMediaUrl.current = null;
    setAsset(null);
  }
  async function sendMessage() {
    if (
      chatAuthorityLocked ||
      !user ||
      !canLoadProtectedChat ||
      !hasSendableMessage ||
      (!chatWriteAuthority && !writer.current())
    )
      return;
    if (!messageTextIsWithinLimit(text)) {
      notify(
        t("chat.messagesCanBeUpToCharacters", {
          MAX_MESSAGE_TEXT_LENGTH: formatNumber(MAX_MESSAGE_TEXT_LENGTH),
        }),
        "error",
      );
      return;
    }
    const operation =
      submitted.current?.operation ?? activeCompositionOperation.current;
    const actor = writeActor.capture();
    if (!actor || !operation || !sendFlight.current.start(operation)) return;
    const current = () =>
      writeActor.isCurrent(actor) &&
      (submitted.current
        ? submitted.current.actor.actorId === actor.actorId &&
          submitted.current.actor.credentialGeneration ===
            actor.credentialGeneration &&
          isCurrentMessageCompositionOperation(
            submitted.current.operation,
            operation,
          )
        : isCurrentMessageCompositionOperation(
            activeCompositionOperation.current,
            operation,
          ));
    setSendingMedia(true);
    setSendingStage(
      !writer.current() && asset && !uploadedMediaUrl.current
        ? "preparing"
        : "sending",
    );
    let sendWasAttempted = false;
    try {
      let media = uploadedMediaUrl.current ?? undefined;
      // Submitted retries own their original immutable payload, including the original upload.
      if (!writer.current() && asset && !media) {
        const base64 = await assetBase64(asset);
        if (!current()) return;
        setSendingStage("uploading");
        media = (
          await upload.mutateAsync({ base64, mimeType: supportedMime(asset) })
        ).url;
        if (!current()) return;
        uploadedMediaUrl.current = media;
      }
      sendWasAttempted = true;
      setSendingStage("sending");
      submitted.current = { operation, actor };
      const receipt = await writer.execute(
        {
          kind: "message",
          conversationId,
          text: text.trim(),
          ...(media ? { media } : {}),
        },
        createTextReplayAdapter(utils.client.social),
        actor,
        current,
      );
      if (!current()) return;
      uploadedMediaUrl.current = null;
      setUncertainDeliveryOperation(null);
      setText("");
      setAsset(null);
      transcriptAnchor.current.followLatest(scroll.current);
      if (receipt.status === "removed")
        notify(offlineText("messageRemoved"), "info");
      // Receipt settlement grants no read authority after a denial.
      if (
        isCurrentMessageCompositionOperation(
          activeCompositionOperation.current,
          operation,
        )
      ) {
        void messages.refetch();
        void utils.social.conversations.invalidate({
          conversationId,
          viewerScope: actor.actorId,
        });
        void utils.social.conversationsPage.invalidate({
          viewerScope: actor.actorId,
        });
      }
      submitted.current = null;
    } catch (error) {
      if (!current()) return;
      if (sendWasAttempted) {
        setUncertainDeliveryOperation(operation);
        notify(t("chat.weCouldntConfirmThisMessageRetry"), "error");
        if (isExplicitChatEditorAuthorityError(error)) lockChatAuthority();
      } else notify(t("chat.weCouldntPrepareThisAttachmentTry"), "error");
    } finally {
      sendFlight.current.finish(operation);
      if (current()) {
        setSendingMedia(false);
        setSendingStage(null);
      }
    }
  }
  async function reconcileMessage() {
    const owned = submitted.current;
    if (
      !owned ||
      !writer.current() ||
      !writeActor.isCurrent(owned.actor) ||
      !sendFlight.current.start(owned.operation)
    )
      return;
    const current = () =>
      submitted.current === owned && writeActor.isCurrent(owned.actor);
    setReceiptPending(true);
    try {
      const receipt = await writer.reconcileOnly(
        createTextReplayAdapter(utils.client.social),
        owned.actor,
        current,
      );
      if (!current()) return;
      if (receipt.status === "absent") {
        // Keep the original ID/payload; the denied shell can never fresh-send.
        notify(t("chat.weCouldntConfirmThisMessageRetry"), "info");
        return;
      }
      submitted.current = null;
      uploadedMediaUrl.current = null;
      setUncertainDeliveryOperation(null);
      setText("");
      setAsset(null);
      notify(
        receipt.status === "removed"
          ? offlineText("messageRemoved")
          : t("chat.messageDeliveryConfirmed"),
        "info",
      );
    } catch {
      if (current())
        notify(t("chat.weCouldntConfirmThisMessageRetry"), "error");
    } finally {
      sendFlight.current.finish(owned.operation);
      if (writeActor.isCurrent(owned.actor)) setReceiptPending(false);
    }
  }
  async function queueMessage() {
    const operation = activeCompositionOperation.current;
    const actor = writeActor.capture();
    if (
      !outbox ||
      !actor ||
      !operation ||
      asset ||
      chatAuthorityLocked ||
      !sendFlight.current.start(operation)
    )
      throw new Error("Text queue is unavailable");
    const current = () =>
      writeActor.isCurrent(actor) &&
      isCurrentMessageCompositionOperation(
        activeCompositionOperation.current,
        operation,
      );
    try {
      if (!text.trim() || text.trim().length > 5_000)
        throw new Error("Invalid queued text length");
      const original = writer.prepare({
        kind: "message",
        conversationId,
        text,
      });
      await outbox.enqueue(operationIdOf(original), textPayloadOf(original));
      if (!current()) return;
      writer.clear();
      submitted.current = null;
      setText("");
      setUncertainDeliveryOperation(null);
      notify(offlineText("safelyQueued"), "success");
    } catch (error) {
      if (current() && writer.current())
        setUncertainDeliveryOperation(operation);
      throw error;
    } finally {
      sendFlight.current.finish(operation);
    }
  }
  return {
    loadEarlierMessages,
    removeAttachment,
    selectMedia,
    sendMessage,
    queueMessage,
    sendingStage,
    reconcileMessage,
    receiptPending,
  };
}
