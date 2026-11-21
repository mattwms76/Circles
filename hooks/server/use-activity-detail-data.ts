import { trpc } from "@/lib/trpc";

export function useActivityDetailData({
  viewerId,
  activityId,
}: {
  viewerId: number;
  activityId: number;
}) {
  const utils = trpc.useUtils();
  const target = trpc.activity.resolveTarget.useQuery(
    { viewerScope: viewerId, id: activityId },
    {
      enabled: Number.isSafeInteger(viewerId) && viewerId > 0 && activityId > 0,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const markRead = trpc.activity.markRead.useMutation();
  return { utils, target, markRead };
}
