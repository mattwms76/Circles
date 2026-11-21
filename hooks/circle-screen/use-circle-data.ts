import { useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { resolveFnd001QueryDisplayState } from "@/lib/fnd001-query-display-state";
import { resolveD28012CirclePageDisplayStates } from "@/lib/circle-pages";
import {
  canReadCircleHome,
  circleHomeScopeKey,
  resolveCircleHomeUiState,
} from "@/lib/circle-home-ui";
import type { useCircleBase } from "./use-circle-base";

export function useCircleData(
  ctx: Pick<
    ReturnType<typeof useCircleBase>,
    "circleId" | "routeCircleId" | "user"
  >,
) {
  const { circleId, routeCircleId, user } = ctx;
  const circle = trpc.social.circle.useQuery(
    { id: circleId },
    { enabled: !!routeCircleId },
  );
  const group = routeCircleId ? circle.data : undefined;
  const homeScope = { circleId, viewerId: user?.id ?? null };
  const homeScopeKey = circleHomeScopeKey(homeScope);
  const canReadHome = !!group && canReadCircleHome(group);
  const homeQueryEnabled =
    !!routeCircleId &&
    !!group &&
    canReadHome &&
    (group.privacy === "public" || !!user?.id);
  const home = trpc.circleHome.get.useQuery(
    { circleId, viewerScope: user?.id ?? null },
    {
      enabled: homeQueryEnabled,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const homeUi = resolveCircleHomeUiState({
    home: home.data,
    scope: homeScope,
    homeQueryEnabled,
    isError: home.isError,
    isFetchedAfterMount: home.isFetchedAfterMount,
    isFetching: home.isFetching,
  });
  const currentHome = homeUi.home;
  const refetchHome = home.refetch;
  useEffect(() => {
    if (homeQueryEnabled) void refetchHome();
  }, [homeQueryEnabled, homeScopeKey, refetchHome]);
  const circleDisplayState = resolveFnd001QueryDisplayState({
    isLoading: circle.isLoading,
    isError: circle.isError,
    hasContent: !!group,
  });
  const members = trpc.social.membersPage.useInfiniteQuery(
    { circleId, limit: 20 },
    {
      enabled:
        !!routeCircleId &&
        !!group &&
        (group.privacy === "public" || !!group.joined),
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const feed = trpc.social.feedPage.useInfiniteQuery(
    { filter: "for-you", circleId, limit: 20 },
    {
      enabled:
        !!routeCircleId &&
        !!group &&
        (group.privacy === "public" || !!group.joined),
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const memberItems = members.data?.pages.flatMap((page) => page.items) ?? [];
  const visibleMemberItems = memberItems.filter(
    (member) => member.role !== "pending",
  );
  const feedItems = feed.data?.pages.flatMap((page) => page.items) ?? [];
  const canReadCurrentCircleContents =
    !!routeCircleId &&
    !!group &&
    (group.privacy === "public" || !!group.joined);
  const {
    feed: feedDisplayState,
    members: membersDisplayState,
    manageMembers: manageMembersDisplayState,
    managePosts: managePostsDisplayState,
  } = resolveD28012CirclePageDisplayStates({
    canReadCurrentCircleContents,
    feed: {
      itemCount: feedItems.length,
      hasNextPage: !!feed.hasNextPage,
      isLoading: feed.isLoading,
      isError: feed.isError,
      isFetchNextPageError: feed.isFetchNextPageError,
      isRefetchError: feed.isRefetchError,
      error: feed.error,
    },
    members: {
      visibleItemCount: visibleMemberItems.length,
      manageableItemCount: memberItems.length,
      hasNextPage: !!members.hasNextPage,
      isLoading: members.isLoading,
      isError: members.isError,
      isFetchNextPageError: members.isFetchNextPageError,
      isRefetchError: members.isRefetchError,
      error: members.error,
    },
  });
  const isAdmin = group?.role === "owner" || group?.role === "moderator";
  const canManageCircleContents =
    isAdmin &&
    !membersDisplayState.isAuthorizationDenied &&
    !feedDisplayState.isAuthorizationDenied;

  return {
    canManageCircleContents,
    canReadHome,
    circle,
    circleDisplayState,
    currentHome,
    feed,
    feedDisplayState,
    feedItems,
    group,
    home,
    homeScopeKey,
    homeUi,
    isAdmin,
    manageMembersDisplayState,
    managePostsDisplayState,
    memberItems,
    members,
    membersDisplayState,
    visibleMemberItems,
  };
}
