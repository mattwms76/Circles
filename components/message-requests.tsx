import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { Button, C, T } from "@/components/circles-ui";
import { UserAvatar } from "@/components/user-avatar";
import { SPACE } from "../lib/ui-scales";
import { useMessageRequestsData } from "../hooks/server/use-message-requests-data";
import { t } from "../lib/i18n";

/**
 * First-contact requests from people the viewer does not follow back. A request carries no
 * message text, so nothing unmoderated reaches the viewer until they accept. Declining is silent.
 */
export function MessageRequests() {
  const router = useRouter();
  const { authState, user, notify } = useCircles();
  const { utils, requests, respond } = useMessageRequestsData({
    authState,
    user,
  });
  const items = requests.data ?? [];
  if (!items.length) return null;

  async function answer(requestId: number, accept: boolean) {
    try {
      const result = await respond.mutateAsync({ requestId, accept });
      await utils.social.messageRequests.invalidate();
      await utils.social.conversationsPage.invalidate();
      if (accept && "conversationId" in result && result.conversationId) {
        router.push(`/chat/${result.conversationId}`);
      }
    } catch {
      notify(t("chat.couldntAnswerThatRequestTryAgain"));
    }
  }

  return (
    <View
      accessibilityLabel={t("chat.messageRequests")}
      style={{
        gap: SPACE[12],
        padding: SPACE[16],
        borderWidth: 1,
        borderColor: C.border,
        borderRadius: 14,
      }}
    >
      <T variant="eyebrow" style={{ color: C.muted }}>
        {t("chat.messageRequests2")}
      </T>
      {items.map((item) => (
        <View key={item.id} style={{ gap: SPACE[8] }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("discover.viewSProfile", {
              name: item.from.name,
            })}
            onPress={() => router.push(`/person/${item.from.id}`)}
            style={{
              minHeight: 48,
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE[12],
            }}
          >
            <UserAvatar
              uri={item.from.avatar}
              name={item.from.name}
              size={40}
              userId={item.from.id}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="bodyStrong">
                {t("chat.wantsToMessageYou", { name: item.from.name })}
              </T>
              {item.from.handle ? (
                <T variant="meta" style={{ color: C.muted }}>
                  @{item.from.handle}
                </T>
              ) : null}
            </View>
          </Pressable>
          <View style={{ flexDirection: "row", gap: SPACE[8] }}>
            <Button
              title={t("chat.accept")}
              accessibilityLabel={t("chat.acceptMessageRequestFrom", {
                name: item.from.name,
              })}
              disabled={respond.isPending}
              onPress={() => void answer(item.id, true)}
            />
            <Button
              title={t("common.decline")}
              accessibilityLabel={t("chat.declineMessageRequestFrom", {
                name: item.from.name,
              })}
              secondary
              disabled={respond.isPending}
              onPress={() => void answer(item.id, false)}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
