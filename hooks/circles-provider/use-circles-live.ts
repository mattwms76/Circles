import { useCallback, useEffect, useRef, useState } from "react";
import {
  registerForPushNotifications,
  subscribeToPushResponses,
} from "../../lib/push-registration";
import {
  activeChatConversationId,
  shouldRefreshActiveChatThread,
} from "../../lib/live-chat-refresh";
import {
  applyHealthyRealtimeEvent,
  invalidateForRealtimeEvent,
} from "../../lib/live-chat-realtime-apply";
import { applyLiveRealtimeEvent } from "../../lib/live-realtime-apply";
import { recordTyping } from "../../lib/typing-store";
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
  // Stream health: true while the realtime stream is live, on web (fetch
  // streaming) and native (XHR streaming). Polling stays as the fallback and
  // the thread's fast poll tightens to a slow cadence while connected.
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
      if (event.type === "typing") {
        recordTyping(event.conversationId, event.userId, event.expiresAt);
        return;
      }
      // Live-stream hints refetch live.chat / live.list; they never touch inbox or activity.
      if (
        applyLiveRealtimeEvent(
          utils as unknown as Parameters<typeof applyLiveRealtimeEvent>[0],
          event,
        )
      ) {
        return;
      }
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
      void registerForPushNotifications(
        (input) => utils.client.push.register.mutate(input),
        userId,
      );
    }
    const connection = connectRealtime(
      handleRealtimeEvent,
      setRealtimeStreamHealthy,
    );
    const stopPushResponses = subscribeToPushResponses?.((route) => {
      void import("expo-router")
        .then(({ router }) => {
          router.push(route as never);
        })
        .catch(() => undefined);
    });
    return () => {
      stopPushResponses?.();
      connection.close();
      setRealtimeStreamHealthy(false);
    };
  }, [authState, visibleUser?.id, utils, handleRealtimeEvent]);

  const forgetPushRegistration = useCallback(() => {
    pushRegisteredFor.current = null;
  }, []);

  return { forgetPushRegistration, realtimeStreamHealthy };
}
