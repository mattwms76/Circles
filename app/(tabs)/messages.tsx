import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useRouter } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { AppShell } from "@/components/app-shell";
import { StatusMessage } from "@/components/status-message";
import { MessageRequests } from "@/components/message-requests";
import { conversationAccessibility } from "@/lib/batch2-message-accessibility";
import { isExplicitChatEditorAuthorityError } from "../../lib/chat-editor-state";
import { inboxMatchState, visibleUnreadCount } from "@/lib/messaging-state";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { type InboxCursor } from "../../shared/inbox-pagination";
import {
  Heading,
  ago,
  Avatar,
  C,
  Empty,
  Icon,
  IconButton,
  Loading,
  Pill,
  s,
  T,
} from "@/components/circles-ui";
import { useMessagesScreenData } from "../../hooks/server/use-messages-screen-data";
import { t } from "../../lib/i18n";
import {
  conversationNameLabel,
  conversationPreviewLabel,
  tabLabel,
} from "../../lib/i18n/labels";
import { useLocale } from "../../lib/i18n/use-locale";

export default function MessagesScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const router = useRouter();
  const { authState, user, refresh, showLogin } = useCircles();
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [paging, setPaging] = useState<{
    scope: string;
    cursors: InboxCursor[];
  }>({ scope: "", cursors: [] });
  const scope = JSON.stringify([
    user?.id ?? null,
    filter,
    search.trim().toLowerCase(),
  ]);
  const cursors = paging.scope === scope ? paging.cursors : [];
  const cursor = cursors.at(-1);
  const { conversations } = useMessagesScreenData({
    user,
    search,
    filter,
    cursor,
    authState,
  });
  const items =
    authState === "authenticated" ? (conversations.data?.items ?? []) : [];
  const matchState = inboxMatchState({
    conversationCount: items.length,
    filteredCount: items.length,
    filter,
    search,
  });
  const populatedInbox = authState === "authenticated" && items.length > 0;
  const authorityError = isExplicitChatEditorAuthorityError(
    conversations.error,
  );
  const inboxUnavailable =
    authState === "authenticated" &&
    !!conversations.error &&
    (items.length === 0 || authorityError);
  const inboxReconnecting =
    authState === "authenticated" &&
    !!conversations.error &&
    items.length > 0 &&
    !authorityError;
  return (
    <AppShell onRefresh={() => conversations.refetch()}>
      <View style={{ gap: populatedInbox ? SPACE[12] : SPACE[20] }}>
        <View
          style={[
            s.between,
            { alignItems: "flex-start", flexWrap: "wrap", gap: SPACE[12] },
          ]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            {populatedInbox ? (
              <Heading variant="title">{t("common.messages")}</Heading>
            ) : (
              <>
                <T variant="eyebrow">{t("chat.keepTheConversationGoing")}</T>
                <Heading style={[s.title, { marginTop: SPACE[8] }]}>
                  {t("chat.aLittleHello")}
                </Heading>
              </>
            )}
          </View>
          <IconButton
            icon="create-outline"
            onPress={() => router.push("/discover")}
            label={t("chat.findSomeoneToMessage")}
            style={{ marginLeft: "auto" }}
          />
        </View>
        <MessageRequests />
        {!populatedInbox && (
          <T variant="body" style={{ color: C.muted }}>
            {t("chat.theBestConnectionsHappenOneConversation")}
          </T>
        )}
        <View
          style={[
            s.row,
            {
              paddingHorizontal: SPACE[16],
              gap: SPACE[8],
              backgroundColor: C.paper,
              borderWidth: 1,
              borderColor: C.controlBorder,
              borderRadius: 13,
            },
          ]}
        >
          <Icon name="search-outline" color={C.muted} size={18} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={t("chat.findAConversation")}
            accessibilityLabel={t("chat.searchConversations")}
            maxLength={120}
            placeholderTextColor={C.muted}
            style={{
              ...TYPE.body,
              paddingVertical: SPACE[14],
              flex: 1,
              minWidth: 0,
              color: C.ink,
            }}
          />
        </View>
        <View style={[s.row, { gap: SPACE[8], flexWrap: "wrap" }]}>
          {["All", "Direct", "Circles"].map((item) => (
            <Pill
              title={tabLabel(item)}
              key={item}
              selected={filter === item}
              onPress={() => setFilter(item)}
            />
          ))}
        </View>
      </View>
      <View style={{ marginTop: populatedInbox ? SPACE[12] : SPACE[24] }}>
        {authState === "checking" ? (
          <View style={{ alignItems: "center", gap: 12, paddingVertical: 32 }}>
            <Loading />
            <StatusMessage
              message={t("chat.checkingYourSignIn")}
              tone="info"
              style={{ fontSize: 14, textAlign: "center" }}
            />
          </View>
        ) : authState === "error" ? (
          <View style={{ gap: 12 }}>
            <StatusMessage
              message={t("chat.weCouldntConfirmYourSignIn")}
              tone="error"
              style={{ fontSize: 14, textAlign: "center" }}
            />
            <Empty
              headingLevel={2}
              icon="cloud-offline-outline"
              title={t("chat.yourInboxIsWaiting")}
              text={t("chat.checkYourConnectionThenTryThe")}
              action={t("common.tryAgain")}
              onAction={refresh}
            />
          </View>
        ) : authState === "guest" ? (
          <Empty
            headingLevel={2}
            icon="chatbubbles-outline"
            title={t("chat.yourConversationsLiveHere")}
            text={t("chat.signInToMessageYourPeople")}
            action={t("common.signIn")}
            onAction={showLogin}
          />
        ) : conversations.isLoading ? (
          <Loading />
        ) : inboxUnavailable ? (
          <View style={{ gap: 12 }}>
            <StatusMessage
              message={t("chat.couldntOpenYourInboxTryAgain")}
              tone="error"
              style={{ fontSize: 14, textAlign: "center" }}
            />
            <Empty
              headingLevel={2}
              title={t("chat.yourInboxIsUnavailableRightNow")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("common.tryAgain")}
              onAction={() => {
                void conversations.refetch();
              }}
            />
          </View>
        ) : cursor && items.length === 0 ? (
          <Empty
            headingLevel={2}
            icon="chatbubble-ellipses-outline"
            title={t("chat.noAccessibleConversationsOnThisPage")}
            text={t("chat.conversationsMayHaveChangedContinueTo")}
            action={t("chat.newestConversations")}
            onAction={() => setPaging({ scope, cursors: [] })}
          />
        ) : matchState === "no-match" ? (
          <Empty
            headingLevel={2}
            icon="search-outline"
            title={t("chat.noConversationsMatchYourFilters")}
            text={t("chat.tryADifferentSearchOrClear")}
            action={t("chat.clearSearchAndFilters")}
            onAction={() => {
              setSearch("");
              setFilter("All");
            }}
          />
        ) : matchState === "empty" ? (
          <Empty
            headingLevel={2}
            icon="chatbubble-ellipses-outline"
            title={t("chat.itStartsWithAHello")}
            text={t("chat.messageACreatorFromTheirProfile")}
            action={t("chat.findYourPeople")}
            onAction={() => router.push("/discover")}
          />
        ) : (
          <>
            {inboxReconnecting && (
              <StatusMessage
                message={t("chat.reconnecting")}
                tone="info"
                style={{ fontSize: 14 }}
              />
            )}
            {items.map((conversation) => {
              const accessibility = conversationAccessibility(
                conversation.name,
                conversation.unread,
              );
              const unreadDisplay = visibleUnreadCount(conversation.unread);
              return (
                <Pressable
                  key={conversation.id}
                  accessibilityRole="button"
                  accessibilityLabel={accessibility.label}
                  accessibilityValue={{ text: accessibility.value }}
                  onPress={() => router.push(`/chat/${conversation.id}`)}
                  style={[
                    s.row,
                    {
                      paddingVertical: SPACE[14],
                      gap: SPACE[14],
                      minHeight: 44,
                      borderBottomWidth: 1,
                      borderColor: C.border,
                    },
                  ]}
                >
                  <View>
                    <Avatar
                      uri={conversation.avatar}
                      name={conversation.name}
                      size={51}
                    />
                    {conversation.kind === "circle" && (
                      <View
                        style={{
                          position: "absolute",
                          bottom: -2,
                          right: -2,
                          borderRadius: 7,
                          backgroundColor: C.sage,
                          padding: 3,
                          borderWidth: 2,
                          borderColor: C.bg,
                        }}
                      >
                        <Icon name="people" size={10} color={C.green} />
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: SPACE[4] }}>
                    <T
                      variant="bodyStrong"
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {conversationNameLabel(conversation.name)}
                    </T>
                    <T
                      variant="meta"
                      numberOfLines={1}
                      style={{ color: C.muted }}
                    >
                      {conversationPreviewLabel(conversation.lastMessage) ||
                        t("chat.noMessagesYet")}
                    </T>
                  </View>
                  <View
                    style={{
                      minWidth: 44,
                      maxWidth: 96,
                      flexShrink: 1,
                      alignItems: "flex-end",
                      gap: SPACE[8],
                    }}
                  >
                    <T
                      variant="meta"
                      numberOfLines={1}
                      style={{ color: C.muted }}
                    >
                      {ago(conversation.updatedAt)}
                    </T>
                    {conversation.unread > 0 && (
                      <View
                        style={{
                          backgroundColor: C.action,
                          borderRadius: 11,
                          minWidth: 22,
                          height: 22,
                          paddingHorizontal: SPACE[6],
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <T
                          variant="badge"
                          style={{
                            // Compact badge exception: 12/17 meets the T leading floor.
                            lineHeight: 17,
                            color: C.actionText,
                          }}
                        >
                          {unreadDisplay}
                        </T>
                      </View>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </>
        )}
        {authState === "authenticated" &&
          !inboxUnavailable &&
          (cursor || conversations.data?.nextCursor) && (
            <View style={[s.row, { gap: 12, paddingVertical: 18 }]}>
              {cursor && (
                <Pill
                  title={t("chat.previousPage")}
                  onPress={() =>
                    setPaging({ scope, cursors: cursors.slice(0, -1) })
                  }
                />
              )}
              {conversations.data?.nextCursor && (
                <Pill
                  title={t("chat.olderConversations")}
                  onPress={() => {
                    const next = conversations.data?.nextCursor;
                    if (next) setPaging({ scope, cursors: [...cursors, next] });
                  }}
                />
              )}
            </View>
          )}
      </View>
    </AppShell>
  );
}
