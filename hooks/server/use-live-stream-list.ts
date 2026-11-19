import { trpc } from "@/lib/trpc";

export function useLiveStreamList() {
  const lives = trpc.live.list.useQuery({}, { refetchInterval: 4000 });
  return { lives };
}
