import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { Pressable, ScrollView, View } from "react-native";
import { UserAvatar } from "@/components/user-avatar";
import { ContentActions } from "@/components/report-controls";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { ago, C, Empty, Icon, s, T } from "@/components/circles-ui";
import { ChatVideo, webLongTextWrap } from "../chat-media-parts";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import type { TranscriptScrollView } from "../../lib/transcript-anchor";

export function ChatThread({
  chatMediaWidth,
  hasOlderPageError,
  isFetchingEarlierMessages,
  loadEarlierMessages,
  loadedMessages,
  messages,
  scroll,
  transcriptAnchor,
  user,
}: Pick<
  ChatScreenModel,
  | "chatMediaWidth"
  | "hasOlderPageError"
  | "isFetchingEarlierMessages"
  | "loadEarlierMessages"
  | "loadedMessages"
  | "messages"
  | "scroll"
  | "transcriptAnchor"
> & { user: NonNullable<ChatScreenModel["user"]> }) {
  return (
    <ScrollView
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      ref={scroll}
      style={{ flex: 1 }}
      scrollEventThrottle={64}
      onScroll={(event) => {
        transcriptAnchor.current.onScroll(
          event.nativeEvent.contentOffset.y,
        );
      }}
      onContentSizeChange={(_, contentHeight) => {
        // A prepended history page keeps the reader anchored to the message
        // they were on; any other growth keeps the viewport on the newest
        // message. Fetch-in-flight flags cannot distinguish the two cases
        // (React Query clears isFetchingNextPage in the same commit), so the
        // page-count seen by the last layout pass decides; see
        // lib/transcript-anchor.
        transcriptAnchor.current.onContentSizeChange(
          contentHeight,
          messages.data?.pages.length,
          scroll.current as TranscriptScrollView | null,
        );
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
          <T style={{ color: C.action, fontSize: 12, fontWeight: "700" }}>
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
                    <ChatVideo uri={message.media} width={chatMediaWidth} />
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
                      name={message.read ? "checkmark-done" : "checkmark"}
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
  );
}
