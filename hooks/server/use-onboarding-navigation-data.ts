import { trpc } from "@/lib/trpc";

export function useOnboardingNavigationData({ enabled }: { enabled: boolean }) {
  const status = trpc.onboarding.status.useQuery(undefined, {
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  return { status };
}
