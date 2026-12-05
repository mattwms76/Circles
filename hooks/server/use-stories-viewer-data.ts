import { trpc } from "@/lib/trpc";

import { STORY_RAIL_PAGE_SIZE } from "../../shared/stories";

export function useStoriesViewerData({
  viewerId,
  authorId,
}: {
  viewerId: number;
  authorId: number;
}) {
  const utils = trpc.useUtils();
  const status = trpc.stories.status.useQuery(undefined, {
    refetchOnMount: "always",
    retry: false,
    staleTime: 0,
  });
  const enabled =
    status.isFetchedAfterMount &&
    !status.isError &&
    !status.isFetching &&
    status.data?.ready === true;
  const author = trpc.stories.author.useQuery(
    { viewerScope: viewerId, authorId },
    { enabled, refetchOnMount: "always", retry: false, staleTime: 0 },
  );
  const rail = trpc.stories.rail.useInfiniteQuery(
    { viewerScope: viewerId, limit: STORY_RAIL_PAGE_SIZE },
    {
      enabled,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    },
  );
  const watch = trpc.stories.watch.useMutation();
  const remove = trpc.stories.delete.useMutation();
  const report = trpc.safety.report.useMutation();
  return { utils, status, enabled, author, rail, watch, remove, report };
}
