import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import { AppShell } from "@/components/app-shell";
import { StatusMessage } from "@/components/status-message";
import { MessageRequests } from "@/components/message-requests";
import { conversationAccessibility } from "@/lib/batch2-message-accessibility";
import { inboxMatchState, visibleUnreadCount } from "@/lib/a26-messaging-state";
import { TYPE, SPACE } from "../../lib/ui-scales";
import {
  INBOX_PAGE_DEFAULT_LIMIT,
  type InboxCursor,
} from "../../shared/inbox-pagination";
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

export default function MessagesScreen() {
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
  const conversations = trpc.social.conversationsPage.useQuery(
    {
      viewerScope: user?.id,
      search: search.trim().slice(0, 120),
      kind:
        filter === "Circles"
          ? "circle"
          : filter === "Direct"
            ? "direct"
            : undefined,
      limit: INBOX_PAGE_DEFAULT_LIMIT,
      cursor,
    },
    {
      enabled: authState === "authenticated" && !!user,
      // Older pages retain their immutable boundary; only the newest visible page is live.
      refetchInterval: cursor ? false : 3000,
    },
  );
  const items =
    authState === "authenticated" ? (conversations.data?.items ?? []) : [];
  const matchState = inboxMatchState({
    conversationCount: items.length,
    filteredCount: items.length,
    filter,
    search,
  });
  const populatedInbox = authState === "authenticated" && items.length > 0;
  return (
    <AppShell>
      <View style={{ gap: populatedInbox ? SPACE[12] : SPACE[20] }}>
        <View
          style={[
            s.between,
            { alignItems: "flex-start", flexWrap: "wrap", gap: SPACE[12] },
          ]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            {populatedInbox ? (
              <Heading variant="title">Messages</Heading>
            ) : (
              <>
                <T variant="eyebrow">KEEP THE CONVERSATION GOING</T>
                <Heading style={[s.title, { marginTop: SPACE[8] }]}>
                  A little hello.
                </Heading>
              </>
            )}
          </View>
          <IconButton
            icon="create-outline"
            onPress={() => router.push("/discover")}
            label="Find someone to message"
            style={{ marginLeft: "auto" }}
          />
        </View>
        <MessageRequests />
        {!populatedInbox && (
          <T variant="body" style={{ color: C.muted }}>
            The best connections happen one conversation at a time.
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
            placeholder="Find a conversation"
            accessibilityLabel="Search conversations"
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
              title={item}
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
              message="Checking your sign-in…"
              tone="info"
              style={{ fontSize: 14, textAlign: "center" }}
            />
          </View>
        ) : authState === "error" ? (
          <View style={{ gap: 12 }}>
            <StatusMessage
              message="We couldn’t confirm your sign-in. Try again."
              tone="error"
              style={{ fontSize: 14, textAlign: "center" }}
            />
            <Empty
              headingLevel={2}
              icon="cloud-offline-outline"
              title="Your inbox is waiting."
              text="Check your connection, then try the sign-in check again."
              action="Try again"
              onAction={refresh}
            />
          </View>
        ) : authState === "guest" ? (
          <Empty
            headingLevel={2}
            icon="chatbubbles-outline"
            title="Your conversations live here."
            text="Sign in to message your people and chat with your circles."
            action="Sign in"
            onAction={showLogin}
          />
        ) : conversations.isLoading ? (
          <Loading />
        ) : conversations.error ? (
          <View style={{ gap: 12 }}>
            <StatusMessage
              message="Couldn’t open your inbox. Try again."
              tone="error"
              style={{ fontSize: 14, textAlign: "center" }}
            />
            <Empty
              headingLevel={2}
              title="Your inbox is unavailable right now."
              text="Check your connection and try again."
              action="Try again"
              onAction={() => {
                void conversations.refetch();
              }}
            />
          </View>
        ) : cursor && items.length === 0 ? (
          <Empty
            headingLevel={2}
            icon="chatbubble-ellipses-outline"
            title="No accessible conversations on this page."
            text="Conversations may have changed. Continue to an older page or return to the newest conversations."
            action="Newest conversations"
            onAction={() => setPaging({ scope, cursors: [] })}
          />
        ) : matchState === "no-match" ? (
          <Empty
            headingLevel={2}
            icon="search-outline"
            title="No conversations match your filters."
            text="Try a different search, or clear your search and filters to see every conversation."
            action="Clear search and filters"
            onAction={() => {
              setSearch("");
              setFilter("All");
            }}
          />
        ) : matchState === "empty" ? (
          <Empty
            headingLevel={2}
            icon="chatbubble-ellipses-outline"
            title="It starts with a hello."
            text="Message a creator from their profile, or open the chat in a circle you’ve joined."
            action="Find your people"
            onAction={() => router.push("/discover")}
          />
        ) : (
          items.map((conversation) => {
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
                    {conversation.name}
                  </T>
                  <T
                    variant="meta"
                    numberOfLines={1}
                    style={{ color: C.muted }}
                  >
                    {conversation.lastMessage || "No messages yet."}
                  </T>
                </View>
                <View
                  style={{
                    width: 44,
                    flexShrink: 0,
                    alignItems: "flex-end",
                    gap: SPACE[8],
                  }}
                >
                  <T variant="meta" style={{ color: C.muted }}>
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
          })
        )}
        {authState === "authenticated" &&
          !conversations.error &&
          (cursor || conversations.data?.nextCursor) && (
            <View style={[s.row, { gap: 12, paddingVertical: 18 }]}>
              {cursor && (
                <Pill
                  title="Previous page"
                  onPress={() =>
                    setPaging({ scope, cursors: cursors.slice(0, -1) })
                  }
                />
              )}
              {conversations.data?.nextCursor && (
                <Pill
                  title="Older conversations"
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
