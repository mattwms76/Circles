import { StatusMessage } from "@/components/status-message";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { AppShell } from "@/components/app-shell";
import { Empty, Loading } from "@/components/circles-ui";
import { ChatGuardRecovery } from "../chat-guard-recovery";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import { ChatHeader } from "./chat-header";
import { ChatThread } from "./chat-thread";
import { ChatSearch } from "./chat-search";
import { ChatComposerArea } from "./chat-composer-area";
import { TypingIndicator } from "./typing-indicator";
import { t } from "../../lib/i18n";

export function ChatScreenView({
  asset,
  authState,
  authorizedConversation,
  chatAuthorityLocked,
  chatMediaWidth,
  compactThread,
  conversationId,
  conversationUnavailable,
  deliveryUncertain,
  reconnecting,
  hasOlderPageError,
  identityExpanded,
  insets,
  isFetchingEarlierMessages,
  loadEarlierMessages,
  loadedMessages,
  messages,
  refresh,
  removeAttachment,
  router,
  scroll,
  selectMedia,
  transcriptAnchor,
  send,
  sendDisabled,
  sendMessage,
  sendingMedia,
  setIdentityExpanded,
  setText,
  showLogin,
  text,
  user,
}: Pick<
  ChatScreenModel,
  | "asset"
  | "authState"
  | "authorizedConversation"
  | "chatAuthorityLocked"
  | "chatMediaWidth"
  | "compactThread"
  | "conversationId"
  | "conversationUnavailable"
  | "deliveryUncertain"
  | "reconnecting"
  | "hasOlderPageError"
  | "identityExpanded"
  | "insets"
  | "isFetchingEarlierMessages"
  | "loadEarlierMessages"
  | "loadedMessages"
  | "messages"
  | "refresh"
  | "removeAttachment"
  | "router"
  | "scroll"
  | "transcriptAnchor"
  | "selectMedia"
  | "send"
  | "sendDisabled"
  | "sendMessage"
  | "sendingMedia"
  | "setIdentityExpanded"
  | "setText"
  | "showLogin"
  | "text"
  | "user"
>) {
  return (
    <AppShell scroll={false} sidebar={false}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ChatHeader
          authorizedConversation={authorizedConversation}
          compactThread={compactThread}
          identityExpanded={identityExpanded}
          router={router}
          setIdentityExpanded={setIdentityExpanded}
        />
        {authState === "checking" ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <View
              style={{ alignItems: "center", gap: 12, paddingVertical: 32 }}
            >
              <Loading />
              <StatusMessage
                message={t("chat.checkingYourSignIn")}
                tone="info"
                style={{ fontSize: 14, textAlign: "center" }}
              />
            </View>
          </ChatGuardRecovery>
        ) : authState === "error" ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <View style={{ gap: 12 }}>
              <StatusMessage
                message={t("chat.weCouldntConfirmYourSignIn")}
                tone="error"
                style={{ fontSize: 14, textAlign: "center" }}
              />
              <Empty
                headingLevel={2}
                icon="cloud-offline-outline"
                title={t("chat.yourConversationIsWaiting")}
                text={t("chat.checkYourConnectionThenTryThe")}
                action={t("common.tryAgain")}
                onAction={refresh}
              />
            </View>
          </ChatGuardRecovery>
        ) : authState === "guest" ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <Empty
              headingLevel={2}
              title={t("chat.yourConversationsArePrivate")}
              text={t("chat.signInToOpenThisConversation")}
              action={t("common.signIn")}
              onAction={showLogin}
            />
          </ChatGuardRecovery>
        ) : !user ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <Empty
              headingLevel={2}
              icon="cloud-offline-outline"
              title={t("chat.yourSignInNeedsAnotherCheck")}
              text={t("chat.tryAgainBeforeOpeningThisConversation")}
              action={t("common.tryAgain")}
              onAction={refresh}
            />
          </ChatGuardRecovery>
        ) : chatAuthorityLocked ? (
          <ChatGuardRecovery bottomInset={insets.bottom}>
            <Empty
              headingLevel={2}
              title={t("chat.thisConversationIsUnavailable")}
              text={t("chat.youNoLongerHaveAccessTo")}
              action={t("chat.backToInbox")}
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
              title={t("chat.thisConversationIsUnavailable")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("chat.backToInbox")}
              onAction={() => router.replace("/messages")}
            />
          </ChatGuardRecovery>
        ) : (
          <>
            {reconnecting && (
              <StatusMessage
                message={t("chat.reconnecting")}
                tone="info"
                style={{ marginBottom: 12 }}
              />
            )}
            <ChatSearch conversationId={conversationId}>
              <ChatThread
                chatMediaWidth={chatMediaWidth}
                conversationId={conversationId}
                hasOlderPageError={hasOlderPageError}
                isFetchingEarlierMessages={isFetchingEarlierMessages}
                loadEarlierMessages={loadEarlierMessages}
                loadedMessages={loadedMessages}
                messages={messages}
                scroll={scroll}
                transcriptAnchor={transcriptAnchor}
                user={user}
              />
            </ChatSearch>
            <TypingIndicator />
            <ChatComposerArea
              conversationId={conversationId}
              removeAttachment={removeAttachment}
              asset={asset}
              chatAuthorityLocked={chatAuthorityLocked}
              deliveryUncertain={deliveryUncertain}
              insets={insets}
              selectMedia={selectMedia}
              send={send}
              sendDisabled={sendDisabled}
              sendMessage={sendMessage}
              sendingMedia={sendingMedia}
              setText={setText}
              text={text}
            />
          </>
        )}
      </KeyboardAvoidingView>
    </AppShell>
  );
}
