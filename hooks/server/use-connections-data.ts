import { trpc } from "@/lib/trpc";

/** One page-at-a-time list of a person's followers or the people they follow. */
export function useConnectionsData({
  userId,
  kind,
  enabled,
}: {
  userId: number;
  kind: "followers" | "following";
  enabled: boolean;
}) {
  const connections = trpc.social.connectionsPage.useInfiniteQuery(
    { userId, kind, limit: 20 },
    {
      enabled,
      retry: false,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const utils = trpc.useUtils();
  const removeFollower = trpc.social.removeFollower.useMutation({
    onSuccess: () => utils.social.connectionsPage.invalidate(),
  });
  return { connections, removeFollower };
}
