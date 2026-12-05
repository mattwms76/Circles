import type { LiveStream } from "@/shared/social";
import { useCircles } from "@/hooks/circles-context";
import {
  LIVE_CHAT_ACTIVE_POLL_MS,
  liveRefetchIntervalMs,
} from "@/lib/live-realtime-apply";
import { trpc } from "@/lib/trpc";

export function useLiveSessionActions({
  streamId,
  user,
  live,
  participantReady,
}: {
  streamId: number;
  user: { id: number; name: string | null } | null;
  live: LiveStream | undefined;
  participantReady: boolean;
}) {
  // Chat, removals and reactions arrive as realtime hints; polling is the fallback.
  const { realtimeStreamHealthy } = useCircles();
  const chat = trpc.live.chat.useQuery(
    { streamId, viewerScope: user?.id },
    {
      enabled: !!user && !!live && participantReady,
      staleTime: 0,
      refetchOnMount: "always",
      refetchInterval: liveRefetchIntervalMs(
        realtimeStreamHealthy,
        LIVE_CHAT_ACTIVE_POLL_MS,
      ),
      retry: false,
    },
  );
  const send = trpc.live.sendChat.useMutation();
  const react = trpc.live.react.useMutation();
  const end = trpc.live.end.useMutation();
  return { chat, send, react, end };
}
