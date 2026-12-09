import { Platform, Pressable, View, type TextStyle } from "react-native";
import { Avatar, C, s, T } from "@/components/circles-ui";
import { confirmAction } from "../../lib/confirm-action";
import { t } from "../../lib/i18n";

const liveChatWrapStyle: TextStyle =
  Platform.OS === "web" ? ({ overflowWrap: "anywhere" } as TextStyle) : {};

export type LiveChatDisplayMessage = {
  id: number;
  userId: number;
  userName: string;
  avatar: string;
  text: string;
  muted?: boolean;
};

export function LiveChatMessageRow({
  busy,
  host,
  message,
  onRemove,
  onSetMuted,
  protectedUserIds,
  viewerId,
}: {
  busy: boolean;
  host: boolean;
  message: LiveChatDisplayMessage;
  onRemove: (chatId: number) => void;
  onSetMuted: (userId: number, muted: boolean) => void;
  /** Host and co-hosts cannot be muted. Chat removal still applies. */
  protectedUserIds?: readonly number[];
  viewerId: number | undefined;
}) {
  const canMute = !protectedUserIds?.includes(message.userId);
  return (
    <View style={[s.row, { gap: 9, alignItems: "flex-start" }]}>
      <Avatar uri={message.avatar} name={message.userName} size={25} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T
          style={[
            { fontSize: 12, lineHeight: 17, fontWeight: "700", minWidth: 0 },
            liveChatWrapStyle,
          ]}
        >
          {message.userName}
        </T>
        <T
          style={[
            {
              fontSize: 14,
              lineHeight: 21,
              color: C.secondary,
              minWidth: 0,
            },
            liveChatWrapStyle,
          ]}
        >
          {message.text}
        </T>
        {host && message.userId !== viewerId ? (
          <View style={[s.row, { gap: 12, marginTop: 4 }]}>
            <Pressable
              onPress={() => {
                void confirmAction(
                  t("live.removeThisChatMessageQuestion"),
                  t("live.removeThisChatMessageNote"),
                  t("live.remove"),
                ).then((confirmed) => {
                  if (confirmed) onRemove(message.id);
                });
              }}
              disabled={busy}
              accessibilityState={{ disabled: busy }}
              accessibilityRole="button"
              accessibilityLabel={t("live.removeChatMessage", {
                name: message.userName,
              })}
              hitSlop={8}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <T variant="meta" style={{ color: C.secondary }}>
                {t("live.remove")}
              </T>
            </Pressable>
            {canMute ? (
              <Pressable
                onPress={() => onSetMuted(message.userId, !message.muted)}
                disabled={busy}
                accessibilityState={{ disabled: busy }}
                accessibilityRole="button"
                accessibilityLabel={
                  message.muted
                    ? t("live.unmuteViewer", { name: message.userName })
                    : t("live.muteViewerInStream", { name: message.userName })
                }
                hitSlop={8}
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <T variant="meta" style={{ color: C.action }}>
                  {message.muted ? t("live.unmute") : t("live.mute")}
                </T>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
