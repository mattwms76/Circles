import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import { AppShell } from "@/components/app-shell";
import { StatusMessage } from "@/components/status-message";
import { conversationAccessibility } from "@/lib/batch2-message-accessibility";
import { inboxMatchState, visibleUnreadCount } from "@/lib/a26-messaging-state";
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
  return (
    <AppShell>
      <View style={{ gap: 19 }}>
        <View
          style={[
            s.between,
            { alignItems: "flex-start", flexWrap: "wrap", gap: 12 },
          ]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <T style={s.eyebrow}>KEEP THE CONVERSATION GOING</T>
            <Heading style={[s.title, { marginTop: 7 }]}>
              A little hello.
            </Heading>
          </View>
          <IconButton
            icon="create-outline"
            onPress={() => router.push("/discover")}
            label="Find someone to message"
            style={{ marginLeft: "auto" }}
          />
        </View>
        <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
          The best connections happen one conversation at a time.
        </T>
        <View
          style={[
            s.row,
            {
              paddingHorizontal: 15,
              gap: 8,
              backgroundColor: C.paper,
              borderWidth: 1,
              borderColor: C.border,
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
              paddingVertical: 14,
              flex: 1,
              fontSize: 14,
              lineHeight: 20,
              color: C.ink,
            }}
          />
        </View>
        <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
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
      <View style={{ marginTop: 22 }}>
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
                    paddingVertical: 19,
                    gap: 14,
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
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <T
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={{ fontSize: 14, fontWeight: "700" }}
                  >
                    {conversation.name}
                  </T>
                  <T numberOfLines={1} style={{ fontSize: 12, color: C.muted }}>
                    {conversation.lastMessage || "No messages yet."}
                  </T>
                </View>
                <View
                  style={{
                    width: 44,
                    flexShrink: 0,
                    alignItems: "flex-end",
                    gap: 8,
                  }}
                >
                  <T style={{ fontSize: 12, lineHeight: 18, color: C.muted }}>
                    {ago(conversation.updatedAt)}
                  </T>
                  {conversation.unread > 0 && (
                    <View
                      style={{
                        backgroundColor: C.action,
                        borderRadius: 10,
                        minWidth: 19,
                        height: 19,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <T
                        style={{
                          fontSize: 10,
                          lineHeight: 15,
                          color: C.actionText,
                          fontWeight: "700",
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
