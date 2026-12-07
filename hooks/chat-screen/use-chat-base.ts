import { useRef, useState, useEffect } from "react";
import { useWindowDimensions, type ScrollViewInstance } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import {
  canSendMessage,
  createMessageCompositionSingleFlight,
  type MessageCompositionOperation,
} from "@/lib/batch2-message-accessibility";
import { authorizedConversationMetadata } from "@/lib/messaging-state";
import { type ChatEditorAuthorityLatch } from "../../lib/chat-editor-state";
import { createReadReceiptCoordinator } from "../../lib/read-receipt-coordinator";
import { createTranscriptAnchor } from "../../lib/transcript-anchor";
import { setActiveChatConversation } from "../../lib/live-chat-refresh";
import { setChatReply } from "../../lib/chat-reply";
import { d28_010ChatAttachmentWidth } from "@/lib/chat-media";
import type { ChatScreenInstanceProps } from "./shared";

export function useChatBase(props: ChatScreenInstanceProps) {
  const { conversationId } = props;
  const router = useRouter();
  const { authState, refresh, user, showLogin, notify, realtimeStreamHealthy } =
    useCircles();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const compactThread = windowWidth - insets.left - insets.right <= 360;
  const scroll = useRef<ScrollViewInstance>(null);
  // Transcript anchoring: a prepended history page must keep the reader anchored
  // instead of jumping to the newest message; see lib/transcript-anchor.
  const transcriptAnchor = useRef(createTranscriptAnchor());
  // The app-level realtime stream reads this registry when a message event
  // arrives so only the thread on screen refreshes immediately. Unmount
  // clears it; see lib/live-chat-refresh.
  useEffect(() => {
    setActiveChatConversation(conversationId);
    return () => {
      setActiveChatConversation(null);
      // A half-chosen reply never outlives the thread (or the signed-in person) it belongs to.
      setChatReply(conversationId, null);
    };
  }, [conversationId]);
  // Read-receipt acknowledgement coordination lives in a lib module so the
  // mid-flight "Seen" race is unit-testable; see lib/read-receipt-coordinator.
  const receiptRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readReceiptCoordinator = useRef<ReturnType<
    typeof createReadReceiptCoordinator
  > | null>(null);
  // Initialize coordinator once in useEffect to avoid ref access during render.
  useEffect(() => {
    if (!readReceiptCoordinator.current) {
      readReceiptCoordinator.current = createReadReceiptCoordinator({
        scheduleRetry: (run, delayMs) => {
          if (receiptRetryTimer.current)
            clearTimeout(receiptRetryTimer.current);
          receiptRetryTimer.current = setTimeout(() => {
            receiptRetryTimer.current = null;
            run();
          }, delayMs);
        },
      });
    }
  }, []);
  const compositionRetryId = useRef<string | null>(null);
  const uploadedMediaUrl = useRef<string | null>(null);
  const compositionRetryScope = useRef<string | null>(null);
  const [text, setText] = useState("");
  const [sendingMedia, setSendingMedia] = useState(false);
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const compositionScope = `${user?.id ?? "guest"}:${conversationId}`;
  const activeCompositionOperation = useRef<MessageCompositionOperation | null>(
    null,
  );
  const compositionGeneration = useRef(0);
  const sendFlight = useRef(createMessageCompositionSingleFlight());
  const chatAuthorityLockScope = useRef<string | null>(null);
  const [uncertainDeliveryOperation, setUncertainDeliveryOperation] =
    useState<MessageCompositionOperation | null>(null);
  const [chatAuthorityLatch, setChatAuthorityLatch] =
    useState<ChatEditorAuthorityLatch | null>(null);
  const [identityExpanded, setIdentityExpanded] = useState(false);
  const deliveryUncertain = uncertainDeliveryOperation !== null;
  const hasSendableMessage = canSendMessage(text, !!asset);
  const canLoadProtectedChat = authState === "authenticated" && !!user;
  const chatMediaWidth = d28_010ChatAttachmentWidth({
    windowWidth,
    leftInset: insets.left,
    rightInset: insets.right,
  });
  const conversationMetadata = trpc.social.conversations.useQuery(
    { conversationId, viewerScope: user?.id },
    {
      enabled: canLoadProtectedChat,
      // Message events invalidate this query in real time; the interval is a
      // backstop for missed events only, so it can run slower than a hot poll.
      refetchInterval: 15000,
    },
  );
  const authorizedConversation = canLoadProtectedChat
    ? authorizedConversationMetadata(conversationMetadata.data, conversationId)
    : null;

  return {
    activeCompositionOperation,
    asset,
    authState,
    authorizedConversation,
    canLoadProtectedChat,
    chatAuthorityLatch,
    chatAuthorityLockScope,
    chatMediaWidth,
    compactThread,
    compositionGeneration,
    compositionRetryId,
    compositionRetryScope,
    compositionScope,
    conversationId,
    conversationMetadata,
    deliveryUncertain,
    hasSendableMessage,
    identityExpanded,
    insets,
    notify,
    readReceiptCoordinator,
    realtimeStreamHealthy,
    receiptRetryTimer,
    transcriptAnchor,
    refresh,
    router,
    scroll,
    sendFlight,
    sendingMedia,
    setAsset,
    setChatAuthorityLatch,
    setIdentityExpanded,
    setSendingMedia,
    setText,
    setUncertainDeliveryOperation,
    showLogin,
    text,
    uploadedMediaUrl,
    user,
  };
}
