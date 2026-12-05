import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { useLayoutEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  View,
  type HostInstance,
  type LayoutChangeEvent,
} from "react-native";
import { UserAvatar } from "@/components/user-avatar";
import { useContentManagerAuthority } from "../../hooks/server/use-content-manager-authority";
import { ContentActionsMenu } from "@/components/report-controls";
import { MoreButton } from "@/components/action-menu";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { ago, C, Empty, Icon, s, T } from "@/components/circles-ui";
import { ChatVideo, webLongTextWrap } from "../chat-media-parts";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import type {
  TranscriptPosition,
  TranscriptScrollView,
} from "../../lib/transcript-anchor";
import {
  findD3WebVisibleRow,
  measureD3WebRow,
} from "../../lib/design-d3-scroll-state";
import { d3Copy } from "../../lib/design-d3-copy";
import { t } from "../../lib/i18n";

export function ChatThread({
  chatMediaWidth,
  authorizedConversation,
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
  | "authorizedConversation"
  | "hasOlderPageError"
  | "isFetchingEarlierMessages"
  | "loadEarlierMessages"
  | "loadedMessages"
  | "messages"
  | "scroll"
  | "transcriptAnchor"
> & { user: NonNullable<ChatScreenModel["user"]> }) {
  const canManage = useContentManagerAuthority({
    circleId:
      authorizedConversation?.kind === "circle"
        ? authorizedConversation.circleId
        : null,
    viewerId: user.id,
    enabled: !!authorizedConversation,
  });
  const [position, setPosition] = useState<TranscriptPosition>({
    away: false,
    newMessages: false,
  });
  const messageNodes = useRef(new Map<number, HostInstance>());
  function measureReadingAnchor() {
    const anchor = transcriptAnchor.current;
    const measurement = anchor.captureMeasurement();
    const view = scroll.current;
    if (!measurement || !view) return;
    const row = messageNodes.current.get(measurement.id);
    if (!row) return;
    const webMeasurement =
      Platform.OS === "web"
        ? measureD3WebRow(view.getScrollableNode(), {
            id: measurement.id,
            node: row,
          })
        : null;
    if (webMeasurement) {
      anchor.onMeasuredAnchor(
        measurement,
        webMeasurement.y,
        webMeasurement.height,
        view,
      );
      return;
    }
    const contentNode = view.getInnerViewNode();
    if (contentNode === undefined) return;
    row.measureLayout(contentNode, (_x, y, _width, height) => {
      if (scroll.current === view)
        anchor.onMeasuredAnchor(measurement, y, height, view);
    });
  }
  useLayoutEffect(
    () =>
      transcriptAnchor.current.subscribe((next) => {
        setPosition((previous) =>
          previous.away === next.away &&
          previous.newMessages === next.newMessages
            ? previous
            : next,
        );
      }),
    [transcriptAnchor],
  );
  useLayoutEffect(() => {
    const newest = loadedMessages.at(-1);
    transcriptAnchor.current.onMessagesChange(
      newest?.id,
      newest?.author.id === user.id,
      loadedMessages.map((row) => row.id),
      scroll.current,
    );
  }, [loadedMessages, user.id, transcriptAnchor, scroll]);
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <ScrollView
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        ref={scroll}
        style={[
          { flex: 1 },
          Platform.OS === "web"
            ? ({ overflowAnchor: "none" } as Record<string, unknown>)
            : {},
        ]}
        scrollEventThrottle={16}
        onLayout={(event) => {
          transcriptAnchor.current.onViewportLayout(
            event.nativeEvent.layout.height,
            scroll.current,
          );
          measureReadingAnchor();
        }}
        onScroll={(event) => {
          transcriptAnchor.current.onScroll(
            event.nativeEvent.contentOffset.y,
            event.nativeEvent.layoutMeasurement?.height,
            Platform.OS === "web"
              ? findD3WebVisibleRow(
                  scroll.current?.getScrollableNode(),
                  loadedMessages.map((message) => ({
                    id: message.id,
                    node: messageNodes.current.get(message.id),
                  })),
                )
              : null,
          );
        }}
        onContentSizeChange={(_, contentHeight) => {
          // The SAME policy handles arrivals, history and media/reflow growth.
          transcriptAnchor.current.onContentSizeChange(
            contentHeight,
            messages.data?.pages.length,
            scroll.current as TranscriptScrollView | null,
          );
          measureReadingAnchor();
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
            canManage={canManage}
            chatMediaWidth={chatMediaWidth}
            onRemoved={() => void messages.refetch()}
            messageRef={(node) => {
              if (node) messageNodes.current.set(message.id, node);
              else messageNodes.current.delete(message.id);
            }}
            onLayout={(event) => {
              const { y, height } = event.nativeEvent.layout;
              // RN Web may deliver a queued layout payload from before a sibling
              // media resize. Never overwrite the current DOM anchor with it.
              const currentWebLayout =
                Platform.OS === "web"
                  ? measureD3WebRow(scroll.current?.getScrollableNode(), {
                      id: message.id,
                      node: messageNodes.current.get(message.id),
                    })
                  : null;
              transcriptAnchor.current.onMessageLayout(
                message.id,
                currentWebLayout?.y ?? y,
                currentWebLayout?.height ?? height,
                scroll.current,
              );
              measureReadingAnchor();
            }}
          />
        ))}
      </ScrollView>
      {position.away && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            position.newMessages ? d3Copy("newMessages") : d3Copy("jumpLatest")
          }
          onPress={() =>
            transcriptAnchor.current.followLatest(scroll.current, true)
          }
          style={{
            position: "absolute",
            bottom: 12,
            right: 16,
            left: 16,
            alignSelf: "center",
            minHeight: 44,
            borderRadius: 14,
            padding: 12,
            backgroundColor: C.sage,
            borderColor: C.controlBorder,
            borderWidth: 1,
          }}
        >
          <T variant="bodyStrong" style={{ color: C.ink, textAlign: "center" }}>
            {position.newMessages
              ? d3Copy("newMessages")
              : d3Copy("jumpLatest")}
          </T>
        </Pressable>
      )}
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
  canManage,
  chatMediaWidth,
  onRemoved,
  onLayout,
  messageRef,
}: {
  message: ChatMessageModel;
  own: boolean;
  canManage: boolean;
  chatMediaWidth: ChatScreenModel["chatMediaWidth"];
  onRemoved: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
  messageRef: (node: HostInstance | null) => void;
}) {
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
      ref={messageRef}
      onLayout={onLayout}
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
                {message.read ? t("chat.seen") : t("chat.sent")}
              </T>
            </>
          )}
        </View>
      </View>
      <ContentActionsMenu
        targetType="message"
        targetId={message.id}
        own={own}
        canManage={canManage}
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
