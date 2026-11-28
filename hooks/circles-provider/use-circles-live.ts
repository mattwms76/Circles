import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { registerForPushNotifications } from "../../lib/push-registration";
import {
  activeChatConversationId,
  shouldRefreshActiveChatThread,
} from "../../lib/live-chat-refresh";
import {
  applyHealthyRealtimeEvent,
  invalidateForRealtimeEvent,
} from "../../lib/live-chat-realtime-apply";
import { connectRealtime } from "../../lib/realtime-client";
import type { RealtimeEvent } from "../../server/realtime-bus";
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
  const streamHealthyRef = useRef(false);
  useEffect(() => {
    streamHealthyRef.current = realtimeStreamHealthy;
  }, [realtimeStreamHealthy]);

  const handleRealtimeEvent = useCallback(
    (event: RealtimeEvent) => {
      const active = activeChatConversationId();
      const viewerId = visibleUser?.id;
      if (!viewerId) return;
      if (streamHealthyRef.current) {
        const threadConversation =
          event.type === "message" &&
          shouldRefreshActiveChatThread(event, active)
            ? active
            : null;
        void applyHealthyRealtimeEvent(
          utils as Parameters<typeof applyHealthyRealtimeEvent>[0],
          event,
          threadConversation,
          viewerId,
        ).catch(() => {
          invalidateForRealtimeEvent(
            utils as Parameters<typeof invalidateForRealtimeEvent>[0],
            event,
            active,
          );
        });
        return;
      }
      invalidateForRealtimeEvent(
        utils as Parameters<typeof invalidateForRealtimeEvent>[0],
        event,
        active,
      );
    },
    [utils, visibleUser?.id],
  );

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
    const connection = connectRealtime(
      handleRealtimeEvent,
      setRealtimeStreamHealthy,
    );
    return () => {
      connection.close();
      setRealtimeStreamHealthy(false);
    };
  }, [authState, visibleUser?.id, utils, handleRealtimeEvent]);

  const forgetPushRegistration = useCallback(() => {
    pushRegisteredFor.current = null;
  }, []);

  return { forgetPushRegistration, realtimeStreamHealthy };
}
