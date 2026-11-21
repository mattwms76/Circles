import { trpc } from "@/lib/trpc";

export function useActivityBadgeData({ viewerId }: { viewerId: number }) {
  const unread = trpc.activity.unreadCount.useQuery(
    { viewerScope: viewerId },
    {
      enabled: Number.isSafeInteger(viewerId) && viewerId > 0,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  return { unread };
}
