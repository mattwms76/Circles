import type { RealtimeEvent } from "../server/realtime-bus";

/**
 * Client half of live-stream realtime. Live hints carry only routing metadata, so applying one
 * means refetching the affected authorized query: live.chat for chat/reaction changes in one
 * stream, live.list (every variant: lobby, live screen, discovery, avatar rings) for viewer
 * counts and start/end. In-flight fetches are kept rather than cancelled so a burst of hints
 * collapses into the request already running.
 */
export type LiveRealtimeUtils = {
  live: {
    hearts: {
      invalidate(
        input?: { streamId: number },
        filters?: undefined,
        options?: { cancelRefetch?: boolean },
      ): void | Promise<void>;
    };
    chat: {
      invalidate(
        input?: { streamId: number },
        filters?: undefined,
        options?: { cancelRefetch?: boolean },
      ): void | Promise<void>;
    };
    list: {
      invalidate(
        input?: undefined,
        filters?: undefined,
        options?: { cancelRefetch?: boolean },
      ): void | Promise<void>;
    };
  };
};

const KEEP_IN_FLIGHT = { cancelRefetch: false } as const;

/** Returns true when the event was a live hint (and has been applied). */
export function applyLiveRealtimeEvent(
  utils: LiveRealtimeUtils,
  event: RealtimeEvent,
): boolean {
  if (event.type === "live_list") {
    void utils.live.list.invalidate(undefined, undefined, KEEP_IN_FLIGHT);
    return true;
  }
  if (event.type !== "live") return false;
  switch (event.kind) {
    case "reaction":
      void utils.live.hearts.invalidate(
        { streamId: event.streamId },
        undefined,
        KEEP_IN_FLIGHT,
      );
      return true;
    case "chat":
    case "chat_removed":
      void utils.live.chat.invalidate(
        { streamId: event.streamId },
        undefined,
        KEEP_IN_FLIGHT,
      );
      return true;
    case "viewers":
      void utils.live.list.invalidate(undefined, undefined, KEEP_IN_FLIGHT);
      return true;
    case "state":
      // Start/end changes both the card and whether chat is still readable.
      void utils.live.list.invalidate(undefined, undefined, KEEP_IN_FLIGHT);
      void utils.live.chat.invalidate(
        { streamId: event.streamId },
        undefined,
        KEEP_IN_FLIGHT,
      );
      return true;
    default:
      return true;
  }
}

/** Fast fallback cadences, used while the realtime stream is down (unchanged from before). */
export const LIVE_CHAT_ACTIVE_POLL_MS = 2_000;
export const LIVE_SCREEN_LIST_ACTIVE_POLL_MS = 4_000;
export const LIVE_LOBBY_ACTIVE_POLL_MS = 5_000;
export const LIVE_AVATAR_ACTIVE_POLL_MS = 10_000;
/** Slow safety net while realtime is connected: it only covers a hint lost in transit. */
export const LIVE_REALTIME_SAFETY_NET_MS = 20_000;
export const LIVE_AVATAR_SAFETY_NET_MS = 30_000;

export function liveRefetchIntervalMs(
  realtimeStreamHealthy: boolean,
  activePollMs: number,
  safetyNetMs = LIVE_REALTIME_SAFETY_NET_MS,
): number {
  return realtimeStreamHealthy
    ? Math.max(activePollMs, safetyNetMs)
    : activePollMs;
}
