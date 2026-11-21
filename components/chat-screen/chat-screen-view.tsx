import { StatusMessage } from "@/components/status-message";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { AppShell } from "@/components/app-shell";
import { Empty, Loading } from "@/components/circles-ui";
import { ChatGuardRecovery } from "../chat-guard-recovery";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import { ChatHeader } from "./chat-header";
import { ChatThread } from "./chat-thread";
import { ChatComposerArea } from "./chat-composer-area";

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
            <ChatThread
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
