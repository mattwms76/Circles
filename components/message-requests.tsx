import { View } from "react-native";
import { useRouter } from "expo-router";
import { useRef } from "react";

import { useCircles } from "@/hooks/circles-context";
import { Button, C, T } from "@/components/circles-ui";
import { SPACE } from "../lib/ui-scales";
import { useMessageRequestsData } from "../hooks/server/use-message-requests-data";
import {
  useScopedUiOperation,
  type UiOperation,
} from "../hooks/use-scoped-ui-operation";
import { d3Copy } from "../lib/design-d3-copy";
import { t } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";

/**
 * First-contact requests from people the viewer does not follow back. A request carries no
 * message text, so nothing unmoderated reaches the viewer until they accept. Declining is silent.
 */
export function MessageRequests() {
  useLocale();
  const router = useRouter();
  const { authState, user, notify } = useCircles();
  const scope = useScopedUiOperation(user?.id ?? null, "message-requests");
  const flight = useRef<UiOperation | null>(null);
  const { utils, requests, respond } = useMessageRequestsData({
    authState,
    user,
  });
  const items =
    authState === "authenticated" && user && !requests.error
      ? (requests.data ?? [])
      : [];
  if (!items.length) return null;

  async function answer(requestId: number, accept: boolean) {
    const operation = scope.capture();
    if (
      !operation ||
      operation.actorId === null ||
      respond.isPending ||
      (flight.current && scope.isCurrent(flight.current))
    )
      return;
    flight.current = operation;
    try {
      const result = await respond.mutateAsync({ requestId, accept });
      if (!scope.isCurrent(operation)) return;
      await utils.social.messageRequests.invalidate();
      if (!scope.isCurrent(operation)) return;
      await utils.social.conversationsPage.invalidate();
      if (!scope.isCurrent(operation)) return;
      if (accept && "conversationId" in result && result.conversationId) {
        router.push(`/chat/${result.conversationId}`);
      }
    } catch {
      if (scope.isCurrent(operation))
        notify(t("chat.couldntAnswerThatRequestTryAgain"));
    } finally {
      if (flight.current === operation) flight.current = null;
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
      <T variant="body" style={{ color: C.secondary }}>
        {d3Copy("requestDecisions")}
      </T>
      {items.map((item) => (
        <View key={item.id} style={{ gap: SPACE[8] }}>
          <T variant="bodyStrong">
            {t("chat.wantsToMessageYou", { name: item.from.name })}
          </T>
          <View
            style={{ flexDirection: "row", gap: SPACE[8], flexWrap: "wrap" }}
          >
            <Button
              title={d3Copy("viewProfile")}
              accessibilityLabel={d3Copy("viewSenderProfile", {
                name: item.from.name,
              })}
              secondary
              onPress={() => router.push(`/person/${item.from.id}`)}
            />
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
