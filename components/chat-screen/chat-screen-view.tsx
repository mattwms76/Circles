import { StatusMessage } from "@/components/status-message";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { AppShell } from "@/components/app-shell";
import { Button, Empty, Loading } from "@/components/circles-ui";
import { ChatGuardRecovery } from "../chat-guard-recovery";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import { ChatHeader } from "./chat-header";
import { ChatThread } from "./chat-thread";
import { ChatComposerArea } from "./chat-composer-area";
import { t } from "../../lib/i18n";

export function ChatScreenView({
  asset,
  authState,
  authorizedConversation,
  chatAuthorityLocked,
  chatMediaWidth,
  compactThread,
  conversationUnavailable,
  deliveryUncertain,
  hasOlderPageError,
  identityExpanded,
  insets,
  isFetchingEarlierMessages,
  loadEarlierMessages,
  loadedMessages,
  messages,
  messagesError,
  refresh,
  removeAttachment,
  router,
  scroll,
  selectMedia,
  transcriptAnchor,
  send,
  sendDisabled,
  sendMessage,
  queueMessage,
  reconcileMessage,
  receiptPending,
  typingCount,
  chatWriteAuthority,
  sendingMedia,
  sendingStage,
  setIdentityExpanded,
  changeChatText,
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
  | "conversationUnavailable"
  | "deliveryUncertain"
  | "hasOlderPageError"
  | "identityExpanded"
  | "insets"
  | "isFetchingEarlierMessages"
  | "loadEarlierMessages"
  | "loadedMessages"
  | "messages"
  | "messagesError"
  | "refresh"
  | "removeAttachment"
  | "router"
  | "scroll"
  | "transcriptAnchor"
  | "selectMedia"
  | "send"
  | "sendDisabled"
  | "sendMessage"
  | "queueMessage"
  | "reconcileMessage"
  | "receiptPending"
  | "typingCount"
  | "chatWriteAuthority"
  | "sendingMedia"
  | "sendingStage"
  | "setIdentityExpanded"
  | "changeChatText"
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
            {deliveryUncertain && (
              <Button
                title={t("chat.checkSubmittedMessage")}
                accessibilityLabel={t("chat.checkSubmittedMessage")}
                secondary
                loading={receiptPending}
                disabled={receiptPending}
                onPress={() => void reconcileMessage()}
              />
            )}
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
              text={
                messagesError?.message ??
                t("chat.thisConversationIsUnavailable")
              }
              action={t("chat.backToInbox")}
              onAction={() => router.replace("/messages")}
            />
          </ChatGuardRecovery>
        ) : (
          <>
            <ChatThread
              authorizedConversation={authorizedConversation}
              chatMediaWidth={chatMediaWidth}
              hasOlderPageError={hasOlderPageError}
              isFetchingEarlierMessages={isFetchingEarlierMessages}
              loadEarlierMessages={loadEarlierMessages}
              loadedMessages={loadedMessages}
              messages={messages}
              scroll={scroll}
              transcriptAnchor={transcriptAnchor}
              user={user}
            />
            <ChatComposerArea
              removeAttachment={removeAttachment}
              asset={asset}
              chatAuthorityLocked={chatAuthorityLocked}
              deliveryUncertain={deliveryUncertain}
              insets={insets}
              selectMedia={selectMedia}
              send={send}
              sendDisabled={sendDisabled}
              sendMessage={sendMessage}
              queueMessage={queueMessage}
              typingCount={typingCount}
              chatWriteAuthority={chatWriteAuthority}
              sendingMedia={sendingMedia}
              sendingStage={sendingStage}
              changeChatText={changeChatText}
              text={text}
            />
          </>
        )}
      </KeyboardAvoidingView>
    </AppShell>
  );
}
