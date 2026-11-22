import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { registerForPushNotifications } from "../../lib/push-registration";
import {
  activeChatConversationId,
  shouldRefreshActiveChatThread,
} from "../../lib/live-chat-refresh";
import { connectRealtime } from "../../lib/realtime-client";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesSession } from "./use-circles-session";

export function useCirclesLive(
  ctx: Pick<ReturnType<typeof useCirclesState>, "utils"> &
    Pick<ReturnType<typeof useCirclesSession>, "authState" | "visibleUser">,
) {
  const { authState, utils, visibleUser } = ctx;
  const pushRegisteredFor = useRef<number | null>(null);
  // Stream health: true only while the web SSE stream is live. Native never
  // connects, so this stays false there and the thread keeps its fast poll.
  const [realtimeStreamHealthy, setRealtimeStreamHealthy] = useState(false);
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
        // The thread on screen refreshes immediately; other conversations
        // ride the next inbox refetch.
        if (shouldRefreshActiveChatThread(event, activeChatConversationId())) {
          void utils.social.messages.invalidate();
        }
>>>>>>> 55a77c5 (Realtime: invalidate the open thread's messages on message events)
      } else {
        void utils.activity.list.invalidate();
        void utils.activity.unreadCount.invalidate();
      }
    }, setRealtimeStreamHealthy);
    return () => {
      connection.close();
      setRealtimeStreamHealthy(false);
    };
  }, [authState, visibleUser?.id, utils]);

  // Logout forgets the registration so the next account registers its own device token.
  const forgetPushRegistration = useCallback(() => {
    pushRegisteredFor.current = null;
  }, []);

  return { forgetPushRegistration, realtimeStreamHealthy };
}
