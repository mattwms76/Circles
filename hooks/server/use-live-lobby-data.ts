import { trpc } from "@/lib/trpc";

export function useLiveLobbyData() {
  const lives = trpc.live.list.useQuery({}, { refetchInterval: 5000 });
  const platformStatus = trpc.platform.status.useQuery(undefined, {
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  return { lives, platformStatus };
}
