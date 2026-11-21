import type { StoryGroup } from "@/shared/stories";
import { trpc } from "@/lib/trpc";

export function useOwnStoriesFallback({
  viewerId,
  currentPages,
  ownRailGroup,
  foreground,
}: {
  viewerId: number | null;
  currentPages: boolean;
  ownRailGroup: StoryGroup | undefined;
  foreground: boolean;
}) {
  const ownStories = trpc.stories.author.useQuery(
    { viewerScope: viewerId ?? 1, authorId: viewerId ?? 1 },
    {
      enabled: !!currentPages && !ownRailGroup && viewerId !== null,
      staleTime: 0,
      refetchOnMount: "always",
      refetchOnWindowFocus: "always",
      refetchInterval: foreground ? 30_000 : false,
      retry: false,
    },
  );
  return { ownStories };
}
