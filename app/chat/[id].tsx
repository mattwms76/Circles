import { controlAccessibilityProps } from "../../lib/control-accessibility";
import {
  Image,
  MediaPlaceholder,
  useMediaSource,
} from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
  type TextStyle,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import { AppShell } from "@/components/app-shell";
import { UserAvatar } from "@/components/user-avatar";
import { SafetyActions } from "@/components/safety-actions";
import { ContentActions, ReportButton } from "@/components/report-controls";
import { TYPE, SPACE } from "../../lib/ui-scales";
import {
  ago,
  C,
  Empty,
  Icon,
  IconButton,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import { useVideoPlayer, VideoView } from "expo-video";
import { assetBase64, supportedMime } from "@/lib/media";
import {
  createMessageCompositionRetryId,
  readReceiptRetryDelayMs,
} from "@/lib/message-composition";
import {
  canSendMessage,
  createMessageCompositionSingleFlight,
  isCurrentMessageCompositionOperation,
  type MessageCompositionOperation,
} from "@/lib/batch2-message-accessibility";
import {
  mergeMessageHistoryPages,
  MESSAGE_PAGE_DEFAULT_LIMIT,
  olderMessagePageCursor,
} from "@/shared/message-pagination";
import {
  authorizedConversationMetadata,
  isDefinitiveMessageApplicationError,
  MAX_MESSAGE_TEXT_LENGTH,
  messageTextIsWithinLimit,
  positiveSafeConversationId,
} from "@/lib/a26-messaging-state";
import {
  canReleaseChatEditorAuthorityLatch,
  createChatEditorAuthorityLatch,
  isExplicitChatEditorAuthorityError,
  type ChatEditorAuthorityLatch,
} from "../../lib/parity27-chat-editor-state";
import { d28_010ChatAttachmentWidth } from "@/lib/d28-010-chat-media";

type ReadReceiptState = {
  scope: string;
  acknowledgedThrough: number;
  targetMessageId: number;
  failedAttempts: number;
  inFlight: boolean;
};

// Web long tokens must contribute a shrinkable min-content width. Native Text
// retains its normal wrapping, without web CSS or message truncation.
const webLongTextWrap: TextStyle =
  Platform.OS === "web" ? ({ overflowWrap: "anywhere" } as TextStyle) : {};

function ChatVideo({ uri, width }: { uri: string; width: number }) {
  const [retryAttempt, setRetryAttempt] = useState(0);
  return (
    <ChatVideoSource
      key={`${uri}:${retryAttempt}`}
      uri={uri}
      width={width}
      onRetry={
        retryAttempt === 0
          ? () => setRetryAttempt((attempt) => attempt + 1)
          : undefined
      }
    />
  );
}

function ChatVideoSource({
  uri,
  width,
  onRetry,
}: {
  uri: string;
  width: number;
  onRetry?: () => void;
}) {
  const source = useMediaSource(uri);
  const player = useVideoPlayer(source);
  const [failed, setFailed] = useState(() => player.status === "error");

  useEffect(() => {
    const subscription = player.addListener("statusChange", ({ status }) => {
      if (status === "error") setFailed(true);
    });
    return () => subscription.remove();
  }, [player]);

  if (source === null) {
    return (
      <MediaPlaceholder
        label="Video attachment loading"
        style={{ width, aspectRatio: 1.38 }}
      />
    );
  }

  if (failed) {
    return (
      <MediaPlaceholder
        label="Video unavailable"
        style={{ width, aspectRatio: 1.38 }}
        retryLabel="Retry video"
        onRetry={onRetry}
      >
        <StatusMessage
          message="Video unavailable."
          tone="error"
          style={{ fontSize: 12, fontWeight: "700", textAlign: "center" }}
        />
      </MediaPlaceholder>
    );
  }

  return (
    <VideoView
      player={player}
      accessible
      accessibilityLabel="Video attachment"
      style={{ width, aspectRatio: 1.38 }}
      nativeControls
      contentFit="contain"
    />
  );
}

function ChatGuardRecovery({
  bottomInset,
  children,
}: {
  bottomInset: number;
  children: ReactNode;
}) {
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        paddingTop: 24,
        paddingHorizontal: 24,
        paddingBottom: Math.max(24, bottomInset + 24),
      }}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const router = useRouter();
  const { user } = useCircles();
  const conversationId = positiveSafeConversationId(id);
  if (!conversationId) {
    return (
      <AppShell>
        <Empty
          icon="chatbubble-ellipses-outline"
          title="This conversation link is invalid."
          text="Open a conversation from your inbox instead."
          action="Back to inbox"
          onAction={() => router.replace("/messages")}
        />
      </AppShell>
    );
  }
  const compositionKey = `${user?.id ?? "guest"}:${conversationId}`;

  return (
    <ChatScreenInstance key={compositionKey} conversationId={conversationId} />
  );
}

function ChatScreenInstance({ conversationId }: { conversationId: number }) {
  const router = useRouter();
  const { authState, refresh, user, showLogin, notify } = useCircles();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const compactThread = windowWidth - insets.left - insets.right <= 360;
  const scroll = useRef<ScrollView>(null);
  const receiptRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readReceipt = useRef<ReadReceiptState>({
    scope: "",
    acknowledgedThrough: 0,
    targetMessageId: 0,
    failedAttempts: 0,
    inFlight: false,
  });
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
      refetchInterval: 3000,
    },
  );
  const authorizedConversation = canLoadProtectedChat
    ? authorizedConversationMetadata(conversationMetadata.data, conversationId)
    : null;
  const messages = trpc.social.messages.useInfiniteQuery(
    { conversationId, limit: MESSAGE_PAGE_DEFAULT_LIMIT },
    {
      enabled: canLoadProtectedChat,
      refetchInterval: 2000,
      getNextPageParam: (lastPage) => olderMessagePageCursor(lastPage),
    },
  );
  const { mutateAsync: markRead } = trpc.social.markRead.useMutation();
  const utils = trpc.useUtils();
  const loadedMessages = mergeMessageHistoryPages(messages.data?.pages ?? []);
  const newestLivePage = messages.data?.pages[0] ?? [];
  const newestDeliveredMessageId = newestLivePage.at(-1)?.id;
  const userId = user?.id;
  const send = trpc.social.sendMessage.useMutation();
  const upload = trpc.social.upload.useMutation();
  const isFetchingEarlierMessages = messages.isFetchingNextPage;
  const hasOlderPageError = messages.isFetchNextPageError;
  const messagesError = messages.error;
  const chatAuthorityScope = `${user?.id ?? "guest"}:${conversationId}`;
  const explicitChatAuthorityLoss =
    isExplicitChatEditorAuthorityError(messages.error) ||
    isExplicitChatEditorAuthorityError(conversationMetadata.error);
  const activeChatAuthorityLatch =
    chatAuthorityLatch?.scope === chatAuthorityScope
      ? chatAuthorityLatch
      : null;
  const pendingChatAuthorityLatch =
    explicitChatAuthorityLoss && activeChatAuthorityLatch === null
      ? createChatEditorAuthorityLatch({
          scope: chatAuthorityScope,
          messagesDataUpdatedAt: messages.dataUpdatedAt,
          metadataDataUpdatedAt: conversationMetadata.dataUpdatedAt,
        })
      : activeChatAuthorityLatch;
  const canReleaseChatAuthority = canReleaseChatEditorAuthorityLatch({
    latch: pendingChatAuthorityLatch,
    scope: chatAuthorityScope,
    transcriptAuthorityAvailable:
      !messages.isError && !messages.error && messages.data !== undefined,
    messagesDataUpdatedAt: messages.dataUpdatedAt,
    metadataAuthorityAvailable:
      !conversationMetadata.isError && authorizedConversation !== null,
    metadataDataUpdatedAt: conversationMetadata.dataUpdatedAt,
  });
  const releaseChatAuthorityLatch =
    !explicitChatAuthorityLoss &&
    activeChatAuthorityLatch !== null &&
    canReleaseChatAuthority;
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
    readReceipt.current = {
      scope: "",
      acknowledgedThrough: 0,
      targetMessageId: 0,
      failedAttempts: 0,
      inFlight: false,
    };
    compositionRetryId.current = null;
    uploadedMediaUrl.current = null;
    compositionRetryScope.current = null;
    activeCompositionOperation.current = null;
  }, [chatAuthorityScope]);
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
  ]);
  useLayoutEffect(() => {
    if (chatAuthorityLocked) {
      clearLockedChatOperations();
      return;
    }
    chatAuthorityLockScope.current = null;
  }, [chatAuthorityLocked, clearLockedChatOperations]);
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
  }, [chatAuthorityLocked, compositionScope]);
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
  ]);
  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: true });
  }, [newestDeliveredMessageId]);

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
        notify("Your photo library could not open.", "error");
      }
    }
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
        `Messages can be up to ${MAX_MESSAGE_TEXT_LENGTH.toLocaleString()} characters. Edit your draft and try again.`,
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
      };
      sendWasAttempted = true;
      await send.mutateAsync(messageInput);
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
          notify(
            "This message was not sent. Update your draft or remove the attachment, then try again.",
            "error",
          );
        } else if (sendWasAttempted) {
          setUncertainDeliveryOperation(operation);
          notify(
            "We couldn’t confirm this message. Retry sends the same message, not a duplicate.",
            "error",
          );
        } else {
          notify(
            "We couldn’t prepare this attachment. Try again when you’re ready.",
            "error",
          );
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
  return (
    <AppShell scroll={false} sidebar={false}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View
          style={[
            s.row,
            {
              gap: SPACE[12],
              paddingHorizontal: compactThread ? SPACE[14] : SPACE[20],
              paddingVertical: SPACE[12],
              borderBottomWidth: 1,
              borderColor: C.border,
            },
          ]}
        >
          <IconButton
            icon="arrow-back"
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/messages")
            }
            label="Back to inbox"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${identityExpanded ? "Hide" : "Show"} full conversation name: ${authorizedConversation?.name || "Your conversation"}`}
            {...controlAccessibilityProps({ expanded: identityExpanded })}
            onPress={() => setIdentityExpanded((expanded) => !expanded)}
            style={{ flex: 1, minWidth: 0, minHeight: 44, gap: SPACE[4] }}
          >
            <T
              variant="cardTitle"
              accessibilityRole="header"
              accessibilityLabel={
                authorizedConversation?.name || "Your conversation"
              }
              {...{ "aria-level": 1 }}
              numberOfLines={2}
              ellipsizeMode="tail"
              style={[{ maxWidth: "100%", minWidth: 0 }, webLongTextWrap]}
            >
              {authorizedConversation?.name || "Your conversation"}
            </T>
            <T variant="meta" style={{ color: C.muted }}>
              Private conversation
            </T>
            <View style={[s.row, { gap: SPACE[4] }]}>
              <T variant="meta" style={{ color: C.action }}>
                {identityExpanded ? "Hide full name" : "Show full name"}
              </T>
              <Icon
                name={identityExpanded ? "chevron-up" : "chevron-down"}
                size={12}
                color={C.action}
              />
            </View>
          </Pressable>
          {!compactThread && (
            <Icon name="chatbubbles-outline" color={C.green} size={23} />
          )}
        </View>
        {authorizedConversation?.kind === "direct" &&
          authorizedConversation.otherUserId != null && (
            <View
              style={{
                paddingHorizontal: compactThread ? SPACE[14] : SPACE[20],
                paddingVertical: SPACE[8],
                borderBottomWidth: 1,
                borderColor: C.border,
              }}
            >
              <SafetyActions
                targetUserId={authorizedConversation.otherUserId}
                targetName={authorizedConversation.name}
                onChanged={(change) => {
                  if (change === "blocked") router.replace("/messages");
                }}
              >
                <ReportButton
                  targetType="user"
                  targetId={authorizedConversation.otherUserId}
                  targetLabel={authorizedConversation.name}
                />
              </SafetyActions>
            </View>
          )}
        {identityExpanded && (
          <ScrollView
            style={{ maxHeight: 160, flexGrow: 0, flexShrink: 1 }}
            contentContainerStyle={{ padding: SPACE[16], gap: SPACE[8] }}
            keyboardShouldPersistTaps="handled"
          >
            <T variant="eyebrow" style={{ color: C.muted }}>
              FULL CONVERSATION NAME
            </T>
            <T
              variant="bodyStrong"
              style={[{ maxWidth: "100%", minWidth: 0 }, webLongTextWrap]}
            >
              {authorizedConversation?.name || "Your conversation"}
            </T>
          </ScrollView>
        )}
        {authState === "checking" ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <View
              style={{ alignItems: "center", gap: 12, paddingVertical: 32 }}
            >
              <Loading />
              <StatusMessage
                message="Checking your sign-in…"
                tone="info"
                style={{ fontSize: 14, textAlign: "center" }}
              />
            </View>
          </ChatGuardRecovery>
        ) : authState === "error" ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <View style={{ gap: 12 }}>
              <StatusMessage
                message="We couldn’t confirm your sign-in. Try again."
                tone="error"
                style={{ fontSize: 14, textAlign: "center" }}
              />
              <Empty
                headingLevel={2}
                icon="cloud-offline-outline"
                title="Your conversation is waiting."
                text="Check your connection, then try the sign-in check again."
                action="Try again"
                onAction={refresh}
              />
            </View>
          </ChatGuardRecovery>
        ) : authState === "guest" ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <Empty
              headingLevel={2}
              title="Your conversations are private."
              text="Sign in to open this conversation."
              action="Sign in"
              onAction={showLogin}
            />
          </ChatGuardRecovery>
        ) : !user ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <Empty
              headingLevel={2}
              icon="cloud-offline-outline"
              title="Your sign-in needs another check."
              text="Try again before opening this conversation."
              action="Try again"
              onAction={refresh}
            />
          </ChatGuardRecovery>
        ) : chatAuthorityLocked ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <Empty
              headingLevel={2}
              title="This conversation is unavailable."
              text="You no longer have access to this conversation."
              action="Back to inbox"
              onAction={() => router.replace("/messages")}
            />
          </ChatGuardRecovery>
        ) : messages.isLoading ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <Loading />
          </ChatGuardRecovery>
        ) : conversationUnavailable ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <Empty
              headingLevel={2}
              title="This conversation is unavailable."
              text={
                messagesError?.message ?? "This conversation is unavailable."
              }
              action="Back to inbox"
              onAction={() => router.replace("/messages")}
            />
          </ChatGuardRecovery>
        ) : (
          <>
            <ScrollView
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              ref={scroll}
              style={{ flex: 1 }}
              onContentSizeChange={() => {
                if (!isFetchingEarlierMessages)
                  scroll.current?.scrollToEnd({ animated: false });
              }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={{ padding: 22, gap: 20, flexGrow: 1 }}
            >
              <View style={{ alignItems: "center", marginBottom: 15 }}>
                <T style={s.eyebrow}>GOOD CONVERSATIONS START WITH KINDNESS</T>
              </View>
              {messages.hasNextPage && !hasOlderPageError && (
                <Pressable
                  disabled={isFetchingEarlierMessages}
                  onPress={loadEarlierMessages}
                  accessibilityRole="button"
                  accessibilityLabel="Load earlier messages"
                  {...controlAccessibilityProps({
                    disabled: isFetchingEarlierMessages,
                    busy: isFetchingEarlierMessages,
                  })}
                  style={{
                    alignSelf: "center",
                    minHeight: 44,
                    paddingHorizontal: 12,
                    justifyContent: "center",
                    opacity: isFetchingEarlierMessages ? 0.5 : 1,
                  }}
                >
                  <T
                    style={{ color: C.action, fontSize: 12, fontWeight: "700" }}
                  >
                    {isFetchingEarlierMessages
                      ? "Loading earlier messages…"
                      : "Load earlier messages"}
                  </T>
                </Pressable>
              )}
              {hasOlderPageError && (
                <Pressable
                  disabled={isFetchingEarlierMessages}
                  onPress={loadEarlierMessages}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading earlier messages"
                  {...controlAccessibilityProps({
                    disabled: isFetchingEarlierMessages,
                    busy: isFetchingEarlierMessages,
                  })}
                  style={{
                    alignSelf: "center",
                    minHeight: 44,
                    paddingHorizontal: 12,
                    justifyContent: "center",
                    opacity: isFetchingEarlierMessages ? 0.5 : 1,
                  }}
                >
                  <T
                    style={{
                      color: C.secondary,
                      fontSize: 12,
                      fontWeight: "700",
                    }}
                  >
                    Could not load earlier messages. Try again.
                  </T>
                </Pressable>
              )}
              {!loadedMessages.length && (
                <Empty
                  headingLevel={2}
                  icon="chatbubble-outline"
                  title="A hello goes a long way."
                  text="You’re connected. Start the conversation."
                />
              )}
              {loadedMessages.map((message) => {
                const own = message.author.id === user.id;
                return (
                  <View
                    key={message.id}
                    style={{
                      flexDirection: own ? "row-reverse" : "row",
                      alignItems: "flex-end",
                      gap: SPACE[8],
                    }}
                  >
                    {!own && (
                      // Reserve exactly the metadata line and column gap so the
                      // avatar's lower edge anchors the bubble, not its timestamp.
                      <View
                        style={{
                          flexShrink: 0,
                          marginBottom: TYPE.meta.lineHeight + SPACE[6],
                        }}
                      >
                        <UserAvatar
                          uri={message.author.avatar}
                          name={message.author.name}
                          size={27}
                          userId={message.author.id}
                        />
                      </View>
                    )}
                    <View
                      style={{
                        maxWidth: "80%",
                        minWidth: 0,
                        flexShrink: 1,
                        alignItems: own ? "flex-end" : "flex-start",
                        gap: SPACE[6],
                      }}
                    >
                      {!own && (
                        <T
                          variant="meta"
                          style={[
                            { color: C.muted, minWidth: 0, maxWidth: "100%" },
                            webLongTextWrap,
                          ]}
                        >
                          {message.author.name}
                        </T>
                      )}
                      <View
                        style={{
                          backgroundColor: own ? C.action : C.paper,
                          borderWidth: own ? 0 : 1,
                          borderColor: C.border,
                          borderRadius: 17,
                          borderBottomRightRadius: own ? 4 : 17,
                          borderBottomLeftRadius: own ? 17 : 4,
                          minWidth: 0,
                          maxWidth: "100%",
                          flexShrink: 1,
                          padding: SPACE[12],
                          gap: SPACE[8],
                        }}
                      >
                        {message.media &&
                          (/\.mp4(?:\.enc)?(?:\?|$)/i.test(message.media) ? (
                            <ChatVideo
                              uri={message.media}
                              width={chatMediaWidth}
                            />
                          ) : (
                            <Image
                              source={{ uri: message.media }}
                              accessible
                              accessibilityLabel="Photo attachment"
                              style={{
                                width: chatMediaWidth,
                                aspectRatio: 1.38,
                                borderRadius: 9,
                              }}
                              contentFit="cover"
                              unavailableLabel="Photo unavailable"
                              retryLabel="Retry photo"
                              unavailableContent={
                                <StatusMessage
                                  message="Photo unavailable."
                                  tone="error"
                                  style={{
                                    fontSize: 12,
                                    fontWeight: "700",
                                    textAlign: "center",
                                  }}
                                />
                              }
                            />
                          ))}
                        {!!message.text && (
                          <T
                            variant="body"
                            style={[
                              {
                                color: own ? C.actionText : C.ink,
                                minWidth: 0,
                                maxWidth: "100%",
                                flexShrink: 1,
                              },
                              webLongTextWrap,
                            ]}
                          >
                            {message.text}
                          </T>
                        )}
                      </View>
                      <ContentActions
                        targetType="message"
                        targetId={message.id}
                        own={own}
                        onRemoved={() => void messages.refetch()}
                      />
                      <View style={[s.row, { gap: SPACE[6] }]}>
                        <T variant="meta" style={{ color: C.muted }}>
                          {ago(message.createdAt)}
                        </T>
                        {own && (
                          <>
                            <Icon
                              name={
                                message.read ? "checkmark-done" : "checkmark"
                              }
                              color={message.read ? C.green : C.muted}
                              size={12}
                            />
                            <T variant="meta" style={{ color: C.muted }}>
                              {message.read ? "Seen" : "Sent"}
                            </T>
                          </>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
            {!chatAuthorityLocked && asset && (
              <View
                style={[
                  s.row,
                  { paddingHorizontal: 22, gap: 10, paddingVertical: 8 },
                ]}
              >
                <Image
                  source={{ uri: asset.uri }}
                  accessible
                  accessibilityLabel={
                    asset.type === "video"
                      ? "Selected video attachment"
                      : "Selected photo attachment"
                  }
                  style={{ width: 54, height: 54, borderRadius: 8 }}
                />
                <T style={{ color: C.muted, fontSize: 12, flex: 1 }}>
                  Ready to share{" "}
                  {asset.type === "video" ? "a video" : "a photo"}
                </T>
                <IconButton
                  icon="close"
                  disabled={deliveryUncertain || sendingMedia}
                  label="Remove selected attachment"
                  onPress={() => {
                    uploadedMediaUrl.current = null;
                    compositionRetryId.current = null;
                    compositionRetryScope.current = null;
                    setAsset(null);
                  }}
                />
              </View>
            )}
            {!chatAuthorityLocked && deliveryUncertain && (
              <View style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
                <StatusMessage
                  message="Delivery is unconfirmed. Retry sends this same message and attachment without creating a new one."
                  tone="error"
                  style={{ fontSize: 12, lineHeight: 18 }}
                />
              </View>
            )}
            {!chatAuthorityLocked && (
              <View
                style={[
                  s.row,
                  {
                    gap: SPACE[8],
                    padding: SPACE[14],
                    paddingBottom: Math.max(
                      SPACE[14],
                      insets.bottom + SPACE[8],
                    ),
                    borderTopWidth: 1,
                    borderColor: C.border,
                    backgroundColor: C.bg,
                  },
                ]}
              >
                <IconButton
                  icon="add-circle-outline"
                  color={C.green}
                  onPress={selectMedia}
                  label="Attach photo or video"
                  style={{ width: 44, height: 44, flexShrink: 0 }}
                  disabled={deliveryUncertain || sendingMedia}
                />
                <TextInput
                  value={text}
                  onChangeText={setText}
                  editable={!deliveryUncertain && !sendingMedia}
                  maxLength={MAX_MESSAGE_TEXT_LENGTH}
                  placeholder="Say something kind…"
                  accessibilityLabel="Message text"
                  placeholderTextColor={C.muted}
                  onSubmitEditing={sendMessage}
                  returnKeyType="send"
                  style={{
                    ...TYPE.body,
                    flex: 1,
                    minWidth: 0,
                    borderWidth: 1,
                    borderColor: C.controlBorder,
                    borderRadius: 24,
                    paddingHorizontal: SPACE[16],
                    paddingVertical: SPACE[10],
                    backgroundColor: C.paper,
                    minHeight: 44,
                    color: C.ink,
                  }}
                />
                <Pressable
                  disabled={sendDisabled}
                  onPress={sendMessage}
                  accessibilityRole="button"
                  accessibilityLabel={
                    deliveryUncertain
                      ? "Retry message delivery"
                      : "Send message"
                  }
                  {...controlAccessibilityProps({
                    disabled: sendDisabled,
                    busy: send.isPending || sendingMedia,
                  })}
                  style={{
                    width: 44,
                    height: 44,
                    flexShrink: 0,
                    borderRadius: 15,
                    backgroundColor: C.action,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: sendDisabled ? 0.5 : 1,
                  }}
                >
                  <Icon name="arrow-up" color={C.actionText} size={22} />
                </Pressable>
              </View>
            )}
          </>
        )}
      </KeyboardAvoidingView>
    </AppShell>
  );
}
