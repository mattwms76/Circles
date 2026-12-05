import { trpc } from "@/lib/trpc";
import type { CreateMode } from "@/lib/feed-ui-helpers";

/**
 * Every server query and mutation the Create screen needs, in one place so the
 * screen only deals with state and presentation. Options are unchanged from
 * when these lived inline in the screen.
 */
export function useCreateData({
  authenticated,
  circleId,
  introductionRequested,
  mode,
  userId,
}: {
  authenticated: boolean;
  circleId: number | undefined;
  introductionRequested: boolean;
  mode: CreateMode;
  userId: number | undefined;
}) {
  const introductionTarget = trpc.onboarding.introductionTarget.useQuery(
    { circleId: circleId ?? 1 },
    {
      enabled: introductionRequested && authenticated,
      staleTime: 0,
      refetchOnMount: "always",
      retry: false,
    },
  );
  const circles = trpc.social.circles.useQuery(
    {},
    {
      enabled: authenticated,
      staleTime: 0,
      refetchOnMount: "always",
      retry: false,
    },
  );
  const profile = trpc.social.profile.useQuery(
    { id: userId },
    { enabled: authenticated },
  );
  const upload = trpc.social.upload.useMutation();
  const post = trpc.social.publishOperation.useMutation();
  const story = trpc.stories.create.useMutation();
  const circle = trpc.social.createCircle.useMutation();
  const live = trpc.live.create.useMutation();
  const platformStatus = trpc.platform.status.useQuery(undefined, {
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  const publicationStatus = trpc.social.publicationStatus.useQuery(undefined, {
    enabled: authenticated && mode === "post",
    retry: false,
    staleTime: 0,
  });
  const storiesStatus = trpc.stories.status.useQuery(undefined, {
    enabled: authenticated && mode === "story",
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  return {
    introductionTarget,
    circles,
    profile,
    upload,
    post,
    story,
    circle,
    live,
    platformStatus,
    publicationStatus,
    storiesStatus,
  };
}
