import { useCircles } from "@/hooks/circles-context";
import {
  LIVE_SCREEN_LIST_ACTIVE_POLL_MS,
  liveRefetchIntervalMs,
} from "@/lib/live-realtime-apply";
import { trpc } from "@/lib/trpc";

export function useLiveStreamList() {
  // Realtime hints refetch this on viewer and start/end changes; polling is the fallback.
  const { realtimeStreamHealthy, user } = useCircles();
  const lives = trpc.live.list.useQuery(
    { viewerScope: user?.id ?? null },
    {
      staleTime: 0,
      refetchOnMount: "always",
      retry: false,
      refetchInterval: liveRefetchIntervalMs(
        realtimeStreamHealthy,
        LIVE_SCREEN_LIST_ACTIVE_POLL_MS,
      ),
    },
  );
  return { lives };
}
