import { IconButton } from "@/components/circles-ui";
import { useConversationMute } from "../../hooks/chat-screen/use-conversation-mute";
import { t } from "../../lib/i18n";

export function ChatMuteButton({
  conversationId,
  muted,
}: {
  conversationId: number;
  muted: boolean;
}) {
  const { setMuted, pending, failed } = useConversationMute(conversationId);
  return (
    <IconButton
      icon={muted ? "notifications-off-outline" : "notifications-outline"}
      disabled={pending}
      onPress={() => void setMuted(!muted)}
      label={
        failed
          ? t("chat.muteFailed")
          : muted
            ? t("chat.unmuteNotifications")
            : t("chat.muteNotifications")
      }
    />
  );
}
