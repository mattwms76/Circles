import { trpc } from "@/lib/trpc";
import { chatThreadRefetchIntervalMs } from "../../lib/live-chat-refresh";
import {
  mergeMessageHistoryPages,
  MESSAGE_PAGE_DEFAULT_LIMIT,
  olderMessagePageCursor,
} from "@/shared/message-pagination";
import {
  canReleaseChatEditorAuthorityLatch,
  createChatEditorAuthorityLatch,
  isExplicitChatEditorAuthorityError,
} from "../../lib/chat-editor-state";
import type { useChatBase } from "./use-chat-base";

export function useChatData(
  ctx: Pick<
    ReturnType<typeof useChatBase>,
    | "authorizedConversation"
    | "canLoadProtectedChat"
    | "chatAuthorityLatch"
    | "conversationId"
    | "conversationMetadata"
    | "realtimeStreamHealthy"
    | "user"
  >,
) {
  const {
    authorizedConversation,
    canLoadProtectedChat,
    chatAuthorityLatch,
    conversationId,
    conversationMetadata,
    realtimeStreamHealthy,
    user,
  } = ctx;
  const messages = trpc.social.messages.useInfiniteQuery(
    {
      conversationId,
      limit: MESSAGE_PAGE_DEFAULT_LIMIT,
      viewerScope: user?.id,
    },
    {
      enabled: canLoadProtectedChat,
      // Fast poll while the realtime stream is down (and always on native,
      // which has no stream); slow backstop while it is live. The stream
      // itself invalidates this query the moment a new message lands.
      refetchInterval: chatThreadRefetchIntervalMs(realtimeStreamHealthy),
      getNextPageParam: (lastPage) => olderMessagePageCursor(lastPage),
    },
  );
  const { mutateAsync: markRead } = trpc.social.markRead.useMutation();
  const utils = trpc.useUtils();
  const loadedMessages = mergeMessageHistoryPages(messages.data?.pages ?? []);
  const newestLivePage = messages.data?.pages[0] ?? [];
  const newestDeliveredMessageId = newestLivePage.length
    ? Math.max(...newestLivePage.map((row) => row.id))
    : undefined;
  const userId = user?.id;
  const send = trpc.social.sendMessageOperation.useMutation();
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

  return {
    activeChatAuthorityLatch,
    chatAuthorityScope,
    explicitChatAuthorityLoss,
    hasOlderPageError,
    isFetchingEarlierMessages,
    loadedMessages,
    markRead,
    messages,
    messagesError,
    newestDeliveredMessageId,
    pendingChatAuthorityLatch,
    releaseChatAuthorityLatch,
    send,
    upload,
    userId,
    utils,
  };
}
