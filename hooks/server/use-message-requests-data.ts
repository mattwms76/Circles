import type { AuthGateState } from "@/lib/feed-ui-helpers";
import { trpc } from "@/lib/trpc";

export function useMessageRequestsData({
  authState,
  user,
}: {
  authState: AuthGateState;
  user: { id: number; name: string | null } | null;
}) {
  const utils = trpc.useUtils();
  const requests = trpc.social.messageRequests.useQuery(undefined, {
    enabled: authState === "authenticated" && !!user,
    // A new request sends the recipient a realtime activity hint, which invalidates this
    // query (lib/live-chat-realtime-apply.ts); the interval is the backstop for missed hints.
    refetchInterval: 15000,
  });
  const respond = trpc.social.respondMessageRequest.useMutation();
  return { utils, requests, respond };
}
