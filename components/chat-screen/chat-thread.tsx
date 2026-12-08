import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  View,
  type HostInstance,
} from "react-native";
import { UserAvatar } from "@/components/user-avatar";
import { ContentActionsMenu } from "@/components/report-controls";
import { MoreButton } from "@/components/action-menu";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { ago, C, Empty, Icon, s, T } from "@/components/circles-ui";
import { ChatVideo, webLongTextWrap } from "../chat-media-parts";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import type { TranscriptScrollView } from "../../lib/transcript-anchor";
import { t } from "../../lib/i18n";
import { MESSAGE_REACTION_EMOJIS } from "../../shared/message-reactions";
import { setChatReply } from "../../lib/chat-reply";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import type { ActionMenuItem } from "@/components/action-menu";

export function ChatThread({
  chatMediaWidth,
  conversationId,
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
  | "conversationId"
  | "hasOlderPageError"
  | "isFetchingEarlierMessages"
  | "loadEarlierMessages"
  | "loadedMessages"
  | "messages"
  | "scroll"
  | "transcriptAnchor"
> & { user: NonNullable<ChatScreenModel["user"]> }) {
  const [unseenBelow, setUnseenBelow] = useState(false);
  const { notify } = useCircles();
  const react = trpc.social.reactToMessage.useMutation({
    onSuccess: () => void messages.refetch(),
    onError: () => notify(t("chat.reactionFailed"), "error"),
  });
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        ref={scroll}
        style={{ flex: 1 }}
        scrollEventThrottle={64}
        onLayout={(event) => {
          transcriptAnchor.current.onLayout(event.nativeEvent.layout.height);
        }}
        onScroll={(event) => {
          transcriptAnchor.current.onScroll(event.nativeEvent.contentOffset.y);
          if (transcriptAnchor.current.isNearBottom()) setUnseenBelow(false);
        }}
        onContentSizeChange={(_, contentHeight) => {
          // A prepended history page keeps the reader anchored to the message
          // they were on; any other growth keeps the viewport on the newest
          // message. Fetch-in-flight flags cannot distinguish the two cases
          // (React Query clears isFetchingNextPage in the same commit), so the
          // page-count seen by the last layout pass decides; see
          // lib/transcript-anchor.
          const growth = transcriptAnchor.current.onContentSizeChange(
            contentHeight,
            messages.data?.pages.length,
            scroll.current as TranscriptScrollView | null,
          );
          if (growth === "held") setUnseenBelow(true);
          if (growth === "pinned") setUnseenBelow(false);
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{ padding: 22, gap: 20, flexGrow: 1 }}
      >
        <View style={{ alignItems: "center", marginBottom: 15 }}>
          <T style={s.eyebrow}>
            {t("chat.goodConversationsStartWithKindness")}
          </T>
        </View>
        {messages.hasNextPage && !hasOlderPageError && (
          <Pressable
            disabled={isFetchingEarlierMessages}
            onPress={loadEarlierMessages}
            accessibilityRole="button"
            accessibilityLabel={t("chat.loadEarlierMessages")}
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
                ? t("chat.loadingEarlierMessages")
                : t("chat.loadEarlierMessages")}
            </T>
          </Pressable>
        )}
        {hasOlderPageError && (
          <Pressable
            disabled={isFetchingEarlierMessages}
            onPress={loadEarlierMessages}
            accessibilityRole="button"
            accessibilityLabel={t("chat.retryLoadingEarlierMessages")}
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
              {t("chat.couldNotLoadEarlierMessagesTry")}
            </T>
          </Pressable>
        )}
        {!loadedMessages.length && (
          <Empty
            headingLevel={2}
            icon="chatbubble-outline"
            title={t("chat.aHelloGoesALongWay")}
            text={t("chat.youreConnectedStartTheConversation")}
          />
        )}
        {loadedMessages.map((message) => (
          <ChatMessage
            key={message.id}
            message={message}
            own={message.author.id === user.id}
            chatMediaWidth={chatMediaWidth}
            onRemoved={() => void messages.refetch()}
            onReply={() =>
              setChatReply(conversationId, {
                id: message.id,
                authorName: message.author.name,
                text: message.text,
                hasMedia: !!message.media,
              })
            }
            onReact={(emoji) =>
              react.mutate({ conversationId, messageId: message.id, emoji })
            }
          />
        ))}
      </ScrollView>
      {unseenBelow ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("chat.newMessages")}
          onPress={() => {
            (scroll.current as TranscriptScrollView | null)?.scrollToEnd({
              animated: true,
            });
            setUnseenBelow(false);
          }}
          style={{
            position: "absolute",
            alignSelf: "center",
            bottom: SPACE[12],
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: SPACE[16],
            borderRadius: 22,
            backgroundColor: C.action,
          }}
        >
          <T variant="bodyStrong" style={{ color: C.actionText }}>
            {t("chat.newMessages")}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

type ChatMessageModel = ChatScreenModel["loadedMessages"][number];

/**
 * One message. Its actions (Report for someone else's message, Delete for your own) stay out
 * of the conversation: long-press the bubble, or on the web use the quiet "⋯" beside it, which
 * appears on hover and is always reachable from the keyboard.
 */
function ChatMessage({
  message,
  own,
  chatMediaWidth,
  onRemoved,
  onReply,
  onReact,
}: {
  message: ChatMessageModel;
  own: boolean;
  chatMediaWidth: ChatScreenModel["chatMediaWidth"];
  onRemoved: () => void;
  onReply: () => void;
  onReact: (emoji: string | null) => void;
}) {
  const mine = message.reactions?.find((reaction) => reaction.mine)?.emoji;
  const reactionItems: ActionMenuItem[] = [
    {
      key: "reply",
      label: t("chat.reply"),
      icon: "arrow-undo-outline",
      onSelect: onReply,
    },
    ...MESSAGE_REACTION_EMOJIS.map((emoji): ActionMenuItem => ({
      key: `react-${emoji}`,
      label: mine === emoji ? `${emoji} ✓` : emoji,
      icon: "happy-outline",
      accessibilityLabel:
        mine === emoji
          ? t("chat.removeReaction", { emoji })
          : t("chat.reactWith", { emoji }),
      onSelect: () => onReact(mine === emoji ? null : emoji),
    })),
  ];
  const trigger = useRef<HostInstance | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const openMenu = () => setMenuOpen(true);
  const groupBubble = Platform.OS !== "web" && !message.media;
  const hoverProps =
    Platform.OS === "web"
      ? ({
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
        } as Record<string, unknown>)
      : {};

  return (
    <View
      {...hoverProps}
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
            flexDirection: own ? "row-reverse" : "row",
            alignItems: "center",
            gap: SPACE[4],
            maxWidth: "100%",
            minWidth: 0,
          }}
        >
          <Pressable
            onLongPress={openMenu}
            delayLongPress={400}
            focusable={false}
            // Native screen readers read a text bubble as one element with a "Message actions"
            // action. Media bubbles stay ungrouped so their own player and retry controls remain
            // reachable; the web keeps its "⋯" button instead.
            accessible={groupBubble}
            accessibilityLabel={
              groupBubble
                ? `${own ? t("chat.you") : message.author.name}: ${message.text}`
                : undefined
            }
            accessibilityHint={t("chat.doubleTapAndHoldForMessage")}
            accessibilityActions={[
              { name: "longpress", label: t("chat.messageActions") },
            ]}
            onAccessibilityAction={openMenu}
            style={{ minWidth: 0, maxWidth: "100%", flexShrink: 1 }}
          >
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
              {message.replyTo && (
                <View
                  style={{
                    borderLeftWidth: 3,
                    borderLeftColor: own ? C.actionText : C.action,
                    paddingLeft: SPACE[8],
                    opacity: 0.85,
                  }}
                >
                  <T
                    variant="meta"
                    style={{ color: own ? C.actionText : C.muted }}
                  >
                    {message.replyTo.authorName}
                  </T>
                  <T
                    variant="meta"
                    numberOfLines={3}
                    ellipsizeMode="tail"
                    style={{ color: own ? C.actionText : C.ink }}
                  >
                    {message.replyTo.text ||
                      (message.replyTo.hasMedia
                        ? t("chat.repliedToPhoto")
                        : "")}
                  </T>
                </View>
              )}
              {message.media &&
                (/\.mp4(?:\.enc)?(?:\?|$)/i.test(message.media) ? (
                  <ChatVideo uri={message.media} width={chatMediaWidth} />
                ) : (
                  <Image
                    source={{ uri: message.media }}
                    accessible
                    accessibilityLabel={t("chat.photoAttachment")}
                    style={{
                      width: chatMediaWidth,
                      aspectRatio: 1.38,
                      borderRadius: 9,
                    }}
                    contentFit="cover"
                    unavailableLabel={t("common.photoUnavailable")}
                    retryLabel={t("common.retryPhoto")}
                    unavailableContent={
                      <StatusMessage
                        message={t("common.photoUnavailable2")}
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
          </Pressable>
          {Platform.OS === "web" && (
            <MoreButton
              buttonRef={trigger}
              label={t("chat.messageActions")}
              expanded={menuOpen}
              visible={hovered || focused}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onPress={openMenu}
            />
          )}
        </View>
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
                {message.seenBy !== undefined
                  ? message.seenBy > 0
                    ? t("chat.seenBy", { count: message.seenBy })
                    : t("chat.sent")
                  : message.read
                    ? t("chat.seen")
                    : t("chat.sent")}
              </T>
            </>
          )}
        </View>
        {!!message.reactions?.length && (
          <View style={[s.row, { gap: SPACE[4], flexWrap: "wrap" }]}>
            {message.reactions.map((reaction) => (
              <Pressable
                key={reaction.emoji}
                onPress={() => onReact(reaction.mine ? null : reaction.emoji)}
                accessibilityRole="button"
                accessibilityLabel={
                  reaction.mine
                    ? t("chat.removeReaction", { emoji: reaction.emoji })
                    : t("chat.reactionsCount", {
                        emoji: reaction.emoji,
                        count: reaction.count,
                      })
                }
                accessibilityHint={
                  reaction.mine
                    ? t("chat.removeReaction", { emoji: reaction.emoji })
                    : t("chat.reactWith", { emoji: reaction.emoji })
                }
                style={{
                  minHeight: 44,
                  minWidth: 44,
                  paddingHorizontal: SPACE[8],
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: reaction.mine ? C.action : C.border,
                  backgroundColor: C.paper,
                  alignItems: "center",
                  justifyContent: "center",
                  flexDirection: "row",
                  gap: SPACE[4],
                }}
              >
                <T variant="meta">{reaction.emoji}</T>
                <T variant="meta" style={{ color: C.muted }}>
                  {reaction.count}
                </T>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      <ContentActionsMenu
        targetType="message"
        targetId={message.id}
        own={own}
        copyableText={message.text}
        extraItems={reactionItems}
        onRemoved={onRemoved}
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={
          own
            ? t("chat.yourMessage")
            : t("chat.messageFrom", { name: message.author.name })
        }
        triggerRef={trigger}
      />
    </View>
  );
}
