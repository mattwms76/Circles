import { useCircles } from "@/hooks/circles-context";
import {
  LIVE_LOBBY_ACTIVE_POLL_MS,
  liveRefetchIntervalMs,
} from "@/lib/live-realtime-apply";
import { trpc } from "@/lib/trpc";

export function useLiveLobbyData() {
  // Realtime live_list hints refetch the lobby on start/end; polling is the fallback.
  const { realtimeStreamHealthy, user } = useCircles();
  const lives = trpc.live.list.useQuery(
    { viewerScope: user?.id ?? null },
    {
      staleTime: 0,
      refetchOnMount: "always",
      retry: false,
      refetchInterval: liveRefetchIntervalMs(
        realtimeStreamHealthy,
        LIVE_LOBBY_ACTIVE_POLL_MS,
      ),
    },
  );
  const platformStatus = trpc.platform.status.useQuery(undefined, {
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  return { lives, platformStatus };
}
