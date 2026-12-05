import { offlineText } from "../../lib/text-outbox-copy";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { Pressable, TextInput, View } from "react-native";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { C, Icon, IconButton, s, T } from "@/components/circles-ui";
import { MAX_MESSAGE_TEXT_LENGTH } from "@/lib/messaging-state";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import { QueueTextButton } from "../text-outbox-controls";
import { t } from "../../lib/i18n";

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
  | "changeChatText"
  | "text"
>) {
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
      {!chatAuthorityLocked && deliveryUncertain && (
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
            onSubmitEditing={sendMessage}
            returnKeyType="send"
            style={{
              ...TYPE.body,
              flex: 1,
              minWidth: 0,
              borderWidth: 1,
              borderColor: C.controlBorder,
              borderRadius: 24,
              paddingHorizontal: SPACE[16],
              paddingVertical: SPACE[10],
              backgroundColor: C.paper,
              minHeight: 44,
              color: C.ink,
            }}
          />
          <Pressable
            disabled={sendDisabled}
            onPress={sendMessage}
            accessibilityRole="button"
            accessibilityLabel={
              deliveryUncertain
                ? t("chat.retryMessageDelivery")
                : t("chat.sendMessage")
            }
            {...controlAccessibilityProps({
              disabled: sendDisabled,
              busy: send.isPending || sendingMedia,
            })}
            style={{
              width: 44,
              height: 44,
              flexShrink: 0,
              borderRadius: 15,
              backgroundColor: C.action,
              alignItems: "center",
              justifyContent: "center",
              opacity: sendDisabled ? 0.5 : 1,
            }}
          >
            <Icon name="arrow-up" color={C.actionText} size={22} />
          </Pressable>
        </View>
      )}
    </>
  );
}
