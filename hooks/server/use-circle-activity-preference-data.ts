import { trpc } from "@/lib/trpc";

export function useCircleActivityPreferenceData({
  viewerId,
  circleId,
}: {
  viewerId: number;
  circleId: number;
}) {
  const preferences = trpc.activity.preferences.useQuery(
    { viewerScope: viewerId, circleId },
    {
      enabled:
        Number.isSafeInteger(viewerId) &&
        viewerId > 0 &&
        Number.isSafeInteger(circleId) &&
        circleId > 0,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const setCircleMuted = trpc.activity.setCircleMuted.useMutation();
  return { preferences, setCircleMuted };
}
