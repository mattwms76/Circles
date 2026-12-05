import { trpc } from "@/lib/trpc";

/** A fresh matching role controls display only; delete APIs recheck serialized authority. */
export function useContentManagerAuthority({
  circleId,
  viewerId,
  enabled,
}: {
  circleId: number | null;
  viewerId: number | null;
  enabled: boolean;
}) {
  const query = trpc.circleHome.get.useQuery(
    { circleId: circleId ?? 0, viewerScope: viewerId },
    {
      enabled: enabled && !!circleId && !!viewerId,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  return (
    enabled &&
    !!circleId &&
    !!viewerId &&
    query.isFetchedAfterMount &&
    !query.isError &&
    !query.isFetching &&
    query.data?.circleId === circleId &&
    query.data?.viewerId === viewerId &&
    query.data?.canManage === true
  );
}
