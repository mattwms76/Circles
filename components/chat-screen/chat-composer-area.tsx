import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { Pressable, TextInput, View } from "react-native";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { C, Icon, IconButton, s, T } from "@/components/circles-ui";
import { MAX_MESSAGE_TEXT_LENGTH } from "@/lib/messaging-state";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";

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
  sendingMedia,
  setText,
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
  | "sendingMedia"
  | "setText"
  | "text"
>) {
  return (
    <>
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
                ? "Selected video attachment"
                : "Selected photo attachment"
            }
            style={{ width: 54, height: 54, borderRadius: 8 }}
          />
          <T style={{ color: C.muted, fontSize: 12, flex: 1 }}>
            Ready to share {asset.type === "video" ? "a video" : "a photo"}
          </T>
          <IconButton
            icon="close"
            disabled={deliveryUncertain || sendingMedia}
            label="Remove selected attachment"
            onPress={removeAttachment}
          />
        </View>
      )}
      {!chatAuthorityLocked && deliveryUncertain && (
        <View style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
          <StatusMessage
            message="Delivery is unconfirmed. Retry sends this same message and attachment without creating a new one."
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
            label="Attach photo or video"
            style={{ width: 44, height: 44, flexShrink: 0 }}
            disabled={deliveryUncertain || sendingMedia}
          />
          <TextInput
            value={text}
            onChangeText={setText}
            editable={!deliveryUncertain && !sendingMedia}
            maxLength={MAX_MESSAGE_TEXT_LENGTH}
            placeholder="Say something kind…"
            accessibilityLabel="Message text"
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
              deliveryUncertain ? "Retry message delivery" : "Send message"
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
