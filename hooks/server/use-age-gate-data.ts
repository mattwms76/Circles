import { trpc } from "@/lib/trpc";

export function useAgeGateData({ signedIn }: { signedIn: boolean }) {
  const status = trpc.onboarding.ageStatus.useQuery(undefined, {
    enabled: signedIn,
    staleTime: 60_000,
  });
  return { status };
}
