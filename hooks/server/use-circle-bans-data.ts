import { trpc } from "@/lib/trpc";

/** An owner or moderator's view of a circle's bans, and the mutation that lifts one. */
export function useCircleBansData({
  circleId,
  enabled,
}: {
  circleId: number;
  enabled: boolean;
}) {
  const bans = trpc.social.bansPage.useInfiniteQuery(
    { circleId, limit: 20 },
    {
      enabled,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const unban = trpc.social.unbanMember.useMutation();
  return { bans, unban };
}
