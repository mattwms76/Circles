import type { LiveStream } from "@/shared/social";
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
  const chat = trpc.live.chat.useQuery(
    { streamId },
    {
      enabled: !!user && !!live && participantReady,
      refetchInterval: 2000,
      retry: false,
    },
  );
  const send = trpc.live.sendChat.useMutation();
  const react = trpc.live.react.useMutation();
  const end = trpc.live.end.useMutation();
  return { chat, send, react, end };
}
