import { trpc } from "@/lib/trpc";

export function useCirclesScreenData({
  search,
  category,
  joinedOnly,
}: {
  search: string;
  category: string;
  joinedOnly: boolean;
}) {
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
