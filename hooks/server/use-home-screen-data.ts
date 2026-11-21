import { trpc } from "@/lib/trpc";

export function useHomeScreenData({
  filter,
  ownProfileInput,
}: {
  filter: "for-you" | "following" | "circles" | "saved";
  ownProfileInput: { id: number } | undefined;
}) {
  const feed = trpc.social.feedPage.useInfiniteQuery(
    { filter, limit: 20 },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const myProfile = trpc.social.profile.useQuery(ownProfileInput, {
    enabled: ownProfileInput !== undefined,
  });
  const lives = trpc.live.list.useQuery({});
  return { feed, myProfile, lives };
}
