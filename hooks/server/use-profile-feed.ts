import type { Profile } from "@/shared/social";
import { trpc } from "@/lib/trpc";

export function useProfileFeed({
  own,
  tab,
  p,
}: {
  own: boolean;
  tab: "Moments" | "Saved";
  p: Profile | null | undefined;
}) {
  const feed = trpc.social.feedPage.useInfiniteQuery(
    {
      filter: own && tab === "Saved" ? "saved" : "for-you",
      authorId: own && tab === "Saved" ? undefined : p?.id,
      limit: 20,
    },
    {
      enabled: !!p,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  return { feed };
}
