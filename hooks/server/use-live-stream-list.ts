import { useCircles } from "@/hooks/circles-context";
import {
  LIVE_SCREEN_LIST_ACTIVE_POLL_MS,
  liveRefetchIntervalMs,
} from "@/lib/live-realtime-apply";
import { trpc } from "@/lib/trpc";

export function useLiveStreamList(streamId?: number) {
  // Realtime hints refetch this on viewer and start/end changes; polling is the fallback.
  // A room passes its stream id so a broadcast outside the newest 100 stays mounted.
  const { realtimeStreamHealthy } = useCircles();
  const lives = trpc.live.list.useQuery(
    streamId === undefined ? {} : { streamId },
    {
      refetchInterval: liveRefetchIntervalMs(
        realtimeStreamHealthy,
        LIVE_SCREEN_LIST_ACTIVE_POLL_MS,
      ),
    },
  );
  return { lives };
}
