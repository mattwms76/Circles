import type { AuthGateState } from "@/lib/feed-ui-helpers";
import { trpc } from "@/lib/trpc";

export function useOnboardingEntryData({
  authState,
  user,
}: {
  authState: AuthGateState;
  user: { id: number; name: string | null } | null;
}) {
  const status = trpc.onboarding.status.useQuery(undefined, {
    enabled: authState === "authenticated" && !!user,
    staleTime: 0,
  });
  return { status };
}
