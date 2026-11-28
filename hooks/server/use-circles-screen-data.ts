import { trpc } from "@/lib/trpc";

export function useCirclesScreenData({
  search,
  category,
  joinedOnly,
  viewerId,
}: {
  search: string;
  category: string;
  joinedOnly: boolean;
  viewerId: number | undefined;
}) {
  const circles = trpc.social.circlesPage.useInfiniteQuery(
    {
      search,
      category: category === "All" ? undefined : category,
      joinedOnly,
      // `joinedOnly` is answered from the caller's own memberships, so the cache
      // key must carry the viewer; otherwise a page loaded for one account can be
      // replayed for the next account on the same device.
      viewerScope: viewerId,
      limit: 20,
    },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  return { circles };
}
