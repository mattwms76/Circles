import { trpc } from "@/lib/trpc";

/** Upcoming streams other hosts scheduled in circles the viewer belongs to. */
export function useCircleScheduledStreams(enabled: boolean) {
  return trpc.live.circleScheduledStreams.useQuery(undefined, {
    enabled,
    retry: false,
  });
}
