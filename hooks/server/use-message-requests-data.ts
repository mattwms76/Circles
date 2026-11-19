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
    refetchInterval: 15000,
  });
  const respond = trpc.social.respondMessageRequest.useMutation();
  return { utils, requests, respond };
}
