import { trpc } from "@/lib/trpc";

export function useActivityInboxData({ viewerId }: { viewerId: number }) {
  const utils = trpc.useUtils();
  const list = trpc.activity.list.useInfiniteQuery(
    { viewerScope: viewerId, limit: 20 },
    {
      enabled: Number.isSafeInteger(viewerId) && viewerId > 0,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const unread = trpc.activity.unreadCount.useQuery(
    { viewerScope: viewerId },
    {
      enabled: Number.isSafeInteger(viewerId) && viewerId > 0,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const markRead = trpc.activity.markRead.useMutation();
  const markAllRead = trpc.activity.markAllRead.useMutation();
  return { utils, list, unread, markRead, markAllRead };
}
