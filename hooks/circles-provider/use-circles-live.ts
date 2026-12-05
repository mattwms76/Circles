import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
import { credentialAdmission } from "../../lib/credential-admission";
import { currentChatRealtimeScope } from "../../lib/chat-realtime-scope";
import { connectRealtime } from "../../lib/realtime-client";
import type { RealtimeEvent } from "../../server/realtime-bus";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesSession } from "./use-circles-session";
import { useLocale } from "../../lib/i18n/use-locale";
import { productionLocale } from "../../shared/locale";

export function useCirclesLive(
  ctx: Pick<
    ReturnType<typeof useCirclesState>,
    "utils" | "credentialAdmissionSnapshot"
  > &
    Pick<ReturnType<typeof useCirclesSession>, "authState" | "visibleUser">,
) {
  const { authState, utils, visibleUser, credentialAdmissionSnapshot } = ctx;
  const activeActor = useRef<{ actorId: number; generation: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    const actor =
      authState === "authenticated" && visibleUser?.id
        ? {
            actorId: visibleUser.id,
            generation: credentialAdmissionSnapshot.generation,
          }
        : null;
    activeActor.current = actor;
    return () => {
      if (activeActor.current === actor) activeActor.current = null;
    };
  }, [authState, visibleUser?.id, credentialAdmissionSnapshot.generation]);
  const pushRegisteredFor = useRef<string | null>(null);
  const locale = useLocale();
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
      const generation = credentialAdmissionSnapshot.generation;
      if (
        !viewerId ||
        activeActor.current?.actorId !== viewerId ||
        activeActor.current.generation !== generation ||
        !credentialAdmission.isGenerationAdmitted(generation)
      )
        return;
      const registeredScope = currentChatRealtimeScope(viewerId, generation);
      const scope = registeredScope ?? {
        actorId: viewerId,
        isCurrent: () =>
          activeActor.current?.actorId === viewerId &&
          activeActor.current.generation === generation &&
          credentialAdmission.isGenerationAdmitted(generation),
      };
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
          event.type === "typing"
            ? (registeredScope?.conversationId ?? null)
            : event.type === "message" &&
                shouldRefreshActiveChatThread(event, active)
              ? active
              : null;
        void applyHealthyRealtimeEvent(
          utils as Parameters<typeof applyHealthyRealtimeEvent>[0],
          event,
          threadConversation,
          scope,
        ).catch(() => {
          invalidateForRealtimeEvent(
            utils as Parameters<typeof invalidateForRealtimeEvent>[0],
            event,
            active,
            scope,
          );
        });
        return;
      }
      invalidateForRealtimeEvent(
        utils as Parameters<typeof invalidateForRealtimeEvent>[0],
        event,
        active,
        scope,
      );
    },
    [utils, visibleUser?.id, credentialAdmissionSnapshot.generation],
  );

  useEffect(() => {
    if (authState !== "authenticated" || !visibleUser?.id) return;
    const userId = visibleUser.id;
    const key = `${userId}:${productionLocale(locale)}`;
    if (pushRegisteredFor.current !== key) {
      const requestPermission = !pushRegisteredFor.current?.startsWith(
        `${userId}:`,
      );
      pushRegisteredFor.current = key;
      void registerForPushNotifications(
        (input) => utils.client.push.register.mutate(input),
        userId,
        requestPermission,
      );
    }
  }, [authState, visibleUser?.id, utils, locale]);

  useEffect(() => {
    if (authState !== "authenticated" || !visibleUser?.id) return;
    const userId = visibleUser.id;
    const connection = connectRealtime(handleRealtimeEvent, (healthy) => {
      if (
        activeActor.current?.actorId === userId &&
        credentialAdmission.isGenerationAdmitted(activeActor.current.generation)
      )
        setRealtimeStreamHealthy(healthy);
    });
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
