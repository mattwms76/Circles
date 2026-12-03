import { useLocalSearchParams, useRouter } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { AppShell } from "@/components/app-shell";

import { Empty } from "@/components/circles-ui";

import { positiveSafeConversationId } from "@/lib/messaging-state";

import { useChatScreen } from "../../hooks/chat-screen/use-chat-screen";
import { ChatScreenView } from "../../components/chat-screen/chat-screen-view";
import type { ChatScreenInstanceProps } from "../../hooks/chat-screen/shared";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function ChatScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const router = useRouter();
  const { user } = useCircles();
  const conversationId = positiveSafeConversationId(id);
  if (!conversationId) {
    return (
      <AppShell>
        <Empty
          icon="chatbubble-ellipses-outline"
          title={t("chat.thisConversationLinkIsInvalid")}
          text={t("chat.openAConversationFromYourInbox")}
          action={t("chat.backToInbox")}
          onAction={() => router.replace("/messages")}
        />
      </AppShell>
    );
  }
  const compositionKey = `${user?.id ?? "guest"}:${conversationId}`;

  return (
    <ChatScreenInstance key={compositionKey} conversationId={conversationId} />
  );
}

function ChatScreenInstance(props: ChatScreenInstanceProps) {
  const composer = useChatScreen(props);
  return <ChatScreenView {...composer} />;
}
