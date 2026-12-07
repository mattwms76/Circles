import { trpc } from "@/lib/trpc";

/** The signed-in host's upcoming schedules, plus schedule and cancel actions that refresh them. */
export function useScheduledStreams(enabled: boolean) {
  const utils = trpc.useUtils();
  const upcoming = trpc.live.upcomingScheduledStreams.useQuery(undefined, {
    enabled,
    retry: false,
  });
  const refresh = () => utils.live.upcomingScheduledStreams.invalidate();
  const schedule = trpc.live.scheduleStream.useMutation({ onSuccess: refresh });
  const cancel = trpc.live.cancelScheduledStream.useMutation({
    onSuccess: refresh,
  });
  const circles = trpc.social.circles.useQuery({}, { enabled, retry: false });
  return { upcoming, schedule, cancel, circles };
}
