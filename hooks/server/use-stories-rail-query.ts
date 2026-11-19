import { trpc } from "@/lib/trpc";

import { STORY_RAIL_PAGE_SIZE } from "@/shared/stories";

export function useStoriesRailQuery({
  viewerId,
  foreground,
}: {
  viewerId: number | null;
  foreground: boolean;
}) {
  const rail = trpc.stories.rail.useInfiniteQuery(
    { viewerScope: viewerId, limit: STORY_RAIL_PAGE_SIZE },
    {
      enabled: viewerId !== null,
      staleTime: 0,
      refetchOnMount: "always",
      refetchOnWindowFocus: "always",
      refetchInterval: foreground ? 30_000 : false,
      retry: false,
      getNextPageParam: (lastPage) =>
        lastPage.ready && lastPage.viewerId === viewerId
          ? (lastPage.nextCursor ?? undefined)
          : undefined,
    },
  );
  return { rail };
}
