import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { Pressable, TextInput, View } from "react-native";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { C, Icon, IconButton, s, T } from "@/components/circles-ui";
import { MAX_MESSAGE_TEXT_LENGTH } from "@/lib/messaging-state";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import { t } from "../../lib/i18n";
import { setChatReply, useChatReply } from "../../lib/chat-reply";

export function ChatComposerArea({
  asset,
  conversationId,
  chatAuthorityLocked,
  deliveryUncertain,
  insets,
  removeAttachment,
  selectMedia,
  send,
  sendDisabled,
  sendMessage,
  sendingMedia,
  setText,
  text,
}: Pick<
  ChatScreenModel,
  | "asset"
  | "conversationId"
  | "chatAuthorityLocked"
  | "deliveryUncertain"
  | "insets"
  | "removeAttachment"
  | "selectMedia"
  | "send"
  | "sendDisabled"
  | "sendMessage"
  | "sendingMedia"
  | "setText"
  | "text"
>) {
  const replyTarget = useChatReply(conversationId);
  return (
    <>
      {!chatAuthorityLocked && replyTarget && (
        <View
          style={[
            s.row,
            { paddingHorizontal: 22, gap: 10, paddingVertical: 8 },
          ]}
        >
          <Icon name="arrow-undo-outline" color={C.muted} size={16} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <T variant="meta" style={{ color: C.muted }}>
              {t("chat.replyingTo", { name: replyTarget.authorName })}
            </T>
            <T
              variant="meta"
              numberOfLines={2}
              ellipsizeMode="tail"
              style={{ color: C.ink }}
            >
              {replyTarget.text ||
                (replyTarget.hasMedia ? t("chat.repliedToPhoto") : "")}
            </T>
          </View>
          <IconButton
            icon="close"
            label={t("chat.cancelReply")}
            onPress={() => setChatReply(conversationId, null)}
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
            onChangeText={setText}
            editable={!deliveryUncertain && !sendingMedia}
            maxLength={MAX_MESSAGE_TEXT_LENGTH}
            placeholder={t("chat.saySomethingKind")}
            accessibilityLabel={t("chat.messageText")}
            placeholderTextColor={C.muted}
            multiline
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
              maxHeight: 140,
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
