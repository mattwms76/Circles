import { useCallback, useEffect, useRef } from "react";
import { Platform } from "react-native";
import { registerForPushNotifications } from "../../lib/push-registration";
import { connectRealtime } from "../../lib/realtime-client";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesSession } from "./use-circles-session";

export function useCirclesLive(
  ctx: Pick<ReturnType<typeof useCirclesState>, "utils"> &
    Pick<ReturnType<typeof useCirclesSession>, "authState" | "visibleUser">,
) {
  const { authState, utils, visibleUser } = ctx;
  const pushRegisteredFor = useRef<number | null>(null);
  useEffect(() => {
    if (authState !== "authenticated" || !visibleUser?.id) return;
    const userId = visibleUser.id;
    if (pushRegisteredFor.current !== userId) {
      pushRegisteredFor.current = userId;
      void registerForPushNotifications((input) =>
        utils.client.push.register.mutate(input),
      );
    }
    if (Platform.OS !== "web") return;
    // Realtime stream (web): refetch the affected lists the moment the server
    // reports a change. Polling stays on as the fallback everywhere.
    const connection = connectRealtime((event) => {
      if (event.type === "message") {
        void utils.social.conversations.invalidate();
      } else {
        void utils.activity.list.invalidate();
        void utils.activity.unreadCount.invalidate();
      }
    });
    return () => connection.close();
  }, [authState, visibleUser?.id, utils]);

  // Logout forgets the registration so the next account registers its own device token.
  const forgetPushRegistration = useCallback(() => {
    pushRegisteredFor.current = null;
  }, []);

  return { forgetPushRegistration };
}
