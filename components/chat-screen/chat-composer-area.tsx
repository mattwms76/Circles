import { offlineText } from "../../lib/text-outbox-copy";
import { useState } from "react";
import { controlFocusStyle } from "../../lib/ui-accessibility";
import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { Platform, TextInput, View } from "react-native";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { Button, C, IconButton, s, T } from "@/components/circles-ui";
import { MAX_MESSAGE_TEXT_LENGTH } from "@/lib/messaging-state";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import { QueueTextButton } from "../text-outbox-controls";
import { d3Copy } from "../../lib/design-d3-copy";
import { t } from "../../lib/i18n";

export const CHAT_EDITOR_MAX_LINES = 5;
export const CHAT_EDITOR_MIN_HEIGHT = 44;
export const CHAT_EDITOR_MAX_HEIGHT =
  TYPE.body.lineHeight * CHAT_EDITOR_MAX_LINES + SPACE[10] * 2 + 2;

export function ChatComposerArea({
  asset,
  chatAuthorityLocked,
  deliveryUncertain,
  insets,
  removeAttachment,
  selectMedia,
  send,
  sendDisabled,
  sendMessage,
  queueMessage,
  typingCount,
  chatWriteAuthority,
  sendingMedia,
  sendingStage,
  changeChatText,
  text,
}: Pick<
  ChatScreenModel,
  | "asset"
  | "chatAuthorityLocked"
  | "deliveryUncertain"
  | "insets"
  | "removeAttachment"
  | "selectMedia"
  | "send"
  | "sendDisabled"
  | "sendMessage"
  | "queueMessage"
  | "typingCount"
  | "chatWriteAuthority"
  | "sendingMedia"
  | "sendingStage"
  | "changeChatText"
  | "text"
>) {
  const [contentHeight, setContentHeight] = useState(CHAT_EDITOR_MIN_HEIGHT);
  const [focused, setFocused] = useState(false);
  const editorHeight = Math.max(
    CHAT_EDITOR_MIN_HEIGHT,
    Math.min(CHAT_EDITOR_MAX_HEIGHT, contentHeight),
  );
  const busy = send.isPending || sendingMedia;
  return (
    <>
      {!chatAuthorityLocked && typingCount > 0 && (
        <View style={{ paddingHorizontal: 22, paddingBottom: 6 }}>
          <StatusMessage
            message={
              typingCount === 1
                ? offlineText("typingOne")
                : offlineText("typingMany")
            }
            tone="info"
          />
        </View>
      )}
      {!chatAuthorityLocked && (
        <View style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
          <QueueTextButton
            onQueue={queueMessage}
            disabled={
              !!asset ||
              sendingMedia ||
              !text.trim() ||
              text.trim().length > 5_000 ||
              (!chatWriteAuthority && !deliveryUncertain)
            }
          />
        </View>
      )}
      {!chatAuthorityLocked && asset && (
        <View
          style={[
            s.row,
            { paddingHorizontal: 22, gap: 10, paddingVertical: 8 },
          ]}
        >
          <Image
            source={{ uri: asset.uri }}
            accessible
            accessibilityLabel={
              asset.type === "video"
                ? t("chat.selectedVideoAttachment")
                : t("chat.selectedPhotoAttachment")
            }
            style={{ width: 54, height: 54, borderRadius: 8 }}
          />
          <T style={{ color: C.muted, fontSize: 12, flex: 1 }}>
            {t("chat.readyToShare")}{" "}
            {asset.type === "video" ? t("chat.aVideo") : t("chat.aPhoto")}
          </T>
          <IconButton
            icon="close"
            disabled={deliveryUncertain || sendingMedia}
            label={t("chat.removeSelectedAttachment")}
            onPress={removeAttachment}
          />
        </View>
      )}
      {!chatAuthorityLocked && busy && (
        <View style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
          <StatusMessage
            message={d3Copy(sendingStage ?? "sending")}
            tone="info"
          />
        </View>
      )}
      {!chatAuthorityLocked && deliveryUncertain && !busy && (
        <View style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
          <StatusMessage
            message={t("chat.deliveryIsUnconfirmedRetrySendsThis")}
            tone="error"
            style={{ fontSize: 12, lineHeight: 18 }}
          />
        </View>
      )}
      {!chatAuthorityLocked && (
        <View
          style={[
            s.row,
            {
              alignItems: "flex-end",
              gap: SPACE[8],
              padding: SPACE[14],
              paddingBottom: Math.max(SPACE[14], insets.bottom + SPACE[8]),
              borderTopWidth: 1,
              borderColor: C.border,
              backgroundColor: C.bg,
            },
          ]}
        >
          <IconButton
            icon="add-circle-outline"
            color={C.green}
            onPress={selectMedia}
            label={t("chat.attachPhotoOrVideo")}
            style={{ width: 44, height: 44, flexShrink: 0 }}
            disabled={deliveryUncertain || sendingMedia}
          />
          <TextInput
            value={text}
            onChangeText={changeChatText}
            editable={chatWriteAuthority && !deliveryUncertain && !sendingMedia}
            maxLength={MAX_MESSAGE_TEXT_LENGTH}
            placeholder={t("chat.saySomethingKind")}
            accessibilityLabel={t("chat.messageText")}
            placeholderTextColor={C.muted}
            multiline
            submitBehavior="newline"
            returnKeyType="default"
            scrollEnabled={contentHeight > CHAT_EDITOR_MAX_HEIGHT}
            onContentSizeChange={(event) =>
              setContentHeight(event.nativeEvent.contentSize.height)
            }
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={{
              ...TYPE.body,
              ...controlFocusStyle(focused, Platform.OS),
              flex: 1,
              minWidth: 0,
              borderWidth: focused ? 2 : 1,
              borderColor: focused ? C.action : C.controlBorder,
              borderRadius: 24,
              paddingHorizontal: focused ? SPACE[16] - 1 : SPACE[16],
              paddingVertical: focused ? SPACE[10] - 1 : SPACE[10],
              backgroundColor: C.paper,
              height: editorHeight,
              maxHeight: CHAT_EDITOR_MAX_HEIGHT,
              minHeight: CHAT_EDITOR_MIN_HEIGHT,
              textAlignVertical: "top",
              color: C.ink,
            }}
          />
          <Button
            title={deliveryUncertain ? d3Copy("retry") : d3Copy("send")}
            disabled={sendDisabled}
            loading={busy}
            onPress={sendMessage}
            accessibilityLabel={
              deliveryUncertain
                ? t("chat.retryMessageDelivery")
                : t("chat.sendMessage")
            }
            style={{ minWidth: 64, flexShrink: 0, borderRadius: 15 }}
          />
        </View>
      )}
    </>
  );
}
