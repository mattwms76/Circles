import { trpc } from "@/lib/trpc";

export function useActivityPreferencesPanelData({
  viewerId,
}: {
  viewerId: number;
}) {
  const preferences = trpc.activity.preferences.useQuery(
    { viewerScope: viewerId },
    {
      enabled: Number.isSafeInteger(viewerId) && viewerId > 0,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const updateCategories = trpc.activity.updateCategories.useMutation();
  return { preferences, updateCategories };
}
