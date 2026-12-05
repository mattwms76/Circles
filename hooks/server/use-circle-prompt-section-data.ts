import { trpc } from "@/lib/trpc";
import { type CircleHome } from "@/shared/circle-home";

export function useCirclePromptSectionData({ home }: { home: CircleHome }) {
  const utils = trpc.useUtils();
  const enabled = home.viewerId !== null;
  const prompt = trpc.circleHome.prompt.useQuery(
    { circleId: home.circleId, viewerScope: home.viewerId },
    { enabled, refetchOnMount: "always", retry: false, staleTime: 0 },
  );
  // Reuse the existing ordinary circle feed contract/cache, not a broader prompt DTO.
  // Attribution and media are visible only after this independently authorized read.
  const responseFeed = trpc.social.feedPage.useInfiniteQuery(
    { filter: "for-you", circleId: home.circleId, limit: 20 },
    {
      enabled,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const setPrompt = trpc.circleHome.setPrompt.useMutation();
  return { utils, prompt, responseFeed, setPrompt };
}
