import { View } from "react-native";
import { useRouter } from "expo-router";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import { Button, C, T } from "@/components/circles-ui";
import { SPACE } from "../lib/ui-scales";

/**
 * First-contact requests from people the viewer does not follow back. A request carries no
 * message text, so nothing unmoderated reaches the viewer until they accept. Declining is silent.
 */
export function MessageRequests() {
  const router = useRouter();
  const { authState, user, notify } = useCircles();
  const utils = trpc.useUtils();
  const requests = trpc.social.messageRequests.useQuery(undefined, {
    enabled: authState === "authenticated" && !!user,
    refetchInterval: 15000,
  });
  const respond = trpc.social.respondMessageRequest.useMutation();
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
      notify("Couldn’t answer that request. Try again.");
    }
  }

  return (
    <View
      accessibilityLabel="Message requests"
      style={{
        gap: SPACE[12],
        padding: SPACE[16],
        borderWidth: 1,
        borderColor: C.border,
        borderRadius: 14,
      }}
    >
      <T variant="eyebrow" style={{ color: C.muted }}>
        MESSAGE REQUESTS
      </T>
      {items.map((item) => (
        <View key={item.id} style={{ gap: SPACE[8] }}>
          <T variant="bodyStrong">{item.from.name} wants to message you</T>
          <View style={{ flexDirection: "row", gap: SPACE[8] }}>
            <Button
              title="Accept"
              accessibilityLabel={`Accept message request from ${item.from.name}`}
              disabled={respond.isPending}
              onPress={() => void answer(item.id, true)}
            />
            <Button
              title="Decline"
              accessibilityLabel={`Decline message request from ${item.from.name}`}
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
