import type { AuthGateState } from "@/lib/feed-ui-helpers";
import { trpc } from "@/lib/trpc";

export function useOnboardingScreenData({
  authState,
  user,
}: {
  authState: AuthGateState;
  user: { id: number; name: string | null } | null;
}) {
  const status = trpc.onboarding.status.useQuery(undefined, {
    enabled: authState === "authenticated" && !!user,
    refetchOnMount: "always",
    staleTime: 0,
    retry: 1,
  });
  return { status };
}
