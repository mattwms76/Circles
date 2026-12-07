import { View } from "react-native";

import { C, T } from "@/components/circles-ui";

import { useTypingCount } from "../../hooks/use-typing-indicator";
import { activeChatConversationId } from "../../lib/live-chat-refresh";
import { SPACE } from "../../lib/ui-scales";
import { t } from "../../lib/i18n";

/** A quiet line above the composer while another participant is typing. */
export function TypingIndicator() {
  const typing = useTypingCount(activeChatConversationId());
  if (typing === 0) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ paddingHorizontal: SPACE[20], paddingBottom: SPACE[4] }}
    >
      <T variant="meta" style={{ color: C.secondary }}>
        {typing === 1
          ? t("chat.someoneIsTyping")
          : t("chat.fewPeopleAreTyping")}
      </T>
    </View>
  );
}
