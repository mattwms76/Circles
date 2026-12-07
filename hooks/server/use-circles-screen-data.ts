import { trpc } from "@/lib/trpc";
import { useDebouncedValue } from "../use-debounced-value";

export function useCirclesScreenData({
  search: typed,
  category,
  joinedOnly,
}: {
  search: string;
  category: string;
  joinedOnly: boolean;
}) {
  const search = useDebouncedValue(typed);
  const circles = trpc.social.circlesPage.useInfiniteQuery(
    {
      search,
      category: category === "All" ? undefined : category,
      joinedOnly,
      limit: 20,
    },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  return { circles };
}
