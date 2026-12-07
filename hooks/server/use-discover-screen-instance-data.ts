import { trpc } from "@/lib/trpc";
import { useDebouncedValue } from "../use-debounced-value";

import { UI_COLLECTION_PAGE_SIZE } from "@/lib/feed-ui-helpers";

export function useDiscoverScreenInstanceData({
  search: typed,
}: {
  search: string;
}) {
  const search = useDebouncedValue(typed);
  const people = trpc.social.profilesPage.useInfiniteQuery(
    { search, limit: UI_COLLECTION_PAGE_SIZE },
    { getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined },
  );
  const circles = trpc.social.circlesPage.useInfiniteQuery(
    { search, limit: UI_COLLECTION_PAGE_SIZE },
    { getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined },
  );
  const feed = trpc.social.feedPage.useInfiniteQuery(
    { filter: "for-you", search, limit: UI_COLLECTION_PAGE_SIZE },
    { getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined },
  );
  const lives = trpc.live.list.useQuery({ search });
  const utils = trpc.useUtils();
  const follow = trpc.social.follow.useMutation();
  return { people, circles, feed, lives, utils, follow };
}
