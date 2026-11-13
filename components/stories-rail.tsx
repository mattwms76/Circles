import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { trpc } from "@/lib/trpc";
import { useForegroundState } from "@/hooks/use-foreground-state";
import {
  currentOwnStoryGroup,
  currentStoriesRailGroups,
} from "../lib/feed-ui-helpers";
import { STORY_RAIL_PAGE_SIZE } from "@/shared/stories";
import { Button, C, Icon, T } from "./circles-ui";
import { UserAvatar } from "./user-avatar";
import { SPACE } from "../lib/ui-scales";
import { HOME_MOMENT_TILE_WIDTH } from "../lib/a26-directory-ui";

export function StoriesRail({
  viewerId,
  ownName,
  ownAvatar,
  onAdd,
  onAuthor,
}: {
  viewerId: number | null;
  ownName: string;
  ownAvatar?: string | null;
  onAdd: () => void;
  onAuthor: (authorId: number) => void;
}) {
  const foreground = useForegroundState();
  const [nowMs, setNowMs] = useState(Date.now);
  const rail = trpc.stories.rail.useInfiniteQuery(
    { viewerScope: viewerId, limit: STORY_RAIL_PAGE_SIZE },
    {
      enabled: viewerId !== null,
      staleTime: 0,
      refetchOnMount: "always",
      refetchOnWindowFocus: "always",
      refetchInterval: foreground ? 30_000 : false,
      retry: false,
      getNextPageParam: (lastPage) =>
        lastPage.ready && lastPage.viewerId === viewerId
          ? (lastPage.nextCursor ?? undefined)
          : undefined,
    },
  );
  useEffect(() => {
    if (!foreground) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [foreground]);

  const pages = rail.data?.pages;
  const confirmed = rail.isFetchedAfterMount;
  const currentPages =
    viewerId !== null &&
    confirmed &&
    !rail.isError &&
    !!pages?.length &&
    pages.every((page) => page.viewerId === viewerId && page.ready);
  const groups = currentStoriesRailGroups({
    pages,
    viewerId,
    confirmed,
    isError: rail.isError,
    nowMs,
    dataUpdatedAt: rail.dataUpdatedAt,
  });
  const ownRailGroup = groups.find((group) => group.author.id === viewerId);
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
  const ownGroup =
    ownRailGroup ??
    (currentPages
      ? currentOwnStoryGroup({
          page: ownStories.data,
          viewerId,
          confirmed: ownStories.isFetchedAfterMount,
          isError: ownStories.isError,
          nowMs,
          dataUpdatedAt: ownStories.dataUpdatedAt,
        })
      : undefined);
  const orderedGroups = ownGroup
    ? [ownGroup, ...groups.filter((group) => group.author.id !== viewerId)]
    : groups;

  return (
    <ScrollView
      horizontal
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      accessibilityLabel="Stories"
      accessibilityHint="Swipe sideways to browse stories that disappear after 24 hours"
      style={{ marginTop: 23, marginBottom: 21 }}
      contentContainerStyle={{
        gap: SPACE[16],
        paddingRight: SPACE[20],
        alignItems: "flex-start",
      }}
    >
      <Pressable
        testID="home-add-story"
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel={
          viewerId === null ? "Sign in to add a story" : "Add story"
        }
        style={{
          alignItems: "center",
          gap: SPACE[6],
          width: HOME_MOMENT_TILE_WIDTH,
          minHeight: 80,
          flexShrink: 0,
        }}
      >
        <View>
          <UserAvatar
            uri={viewerId === null ? undefined : ownAvatar}
            name={ownName}
            size={54}
            userId={viewerId}
          />
          <View
            style={{
              position: "absolute",
              bottom: -1,
              right: -1,
              width: 20,
              height: 20,
              borderRadius: 10,
              borderWidth: 2,
              borderColor: C.bg,
              backgroundColor: C.action,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="add" size={14} color={C.actionText} />
          </View>
        </View>
        <T
          variant="meta"
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{ width: "100%", textAlign: "center", color: C.muted }}
        >
          Add story
        </T>
      </Pressable>
      {viewerId === null ? (
        <T
          testID="home-stories-guest"
          variant="meta"
          style={{ color: C.secondary, maxWidth: 190 }}
        >
          Sign in to share and watch stories.
        </T>
      ) : rail.isError ? (
        <View testID="home-stories-error" style={{ gap: 7, maxWidth: 220 }}>
          <T accessibilityRole="alert" variant="meta">
            We couldn’t load Stories. Please try again.
          </T>
          <Button
            title="Retry Stories"
            secondary
            loading={rail.isFetching}
            onPress={() => void rail.refetch()}
          />
        </View>
      ) : !confirmed || rail.isLoading ? (
        <T
          testID="home-stories-loading"
          variant="meta"
          style={{ color: C.secondary }}
        >
          Loading Stories…
        </T>
      ) : !currentPages ? (
        <View
          testID="home-stories-unavailable"
          style={{ gap: 7, maxWidth: 220 }}
        >
          <T variant="meta" style={{ color: C.secondary }}>
            Stories aren’t available right now.
          </T>
          <Button
            title="Check Stories availability"
            secondary
            loading={rail.isFetching}
            onPress={() => void rail.refetch()}
          />
        </View>
      ) : (
        <>
          {orderedGroups.map((group) => (
            <Pressable
              key={group.author.id}
              testID={`home-story-author-${group.author.id}`}
              onPress={() => onAuthor(group.author.id)}
              accessibilityRole="button"
              accessibilityLabel={`${group.author.id === viewerId ? "Your story" : `${group.author.name}’s stories`}, ${group.hasUnwatched ? "unwatched stories" : "all watched"}`}
              style={{
                alignItems: "center",
                gap: SPACE[6],
                width: HOME_MOMENT_TILE_WIDTH,
                minHeight: 80,
                flexShrink: 0,
              }}
            >
              <View
                testID={
                  group.hasUnwatched
                    ? "story-ring-unwatched"
                    : "story-ring-watched"
                }
                style={{
                  borderWidth: 2,
                  borderColor: group.hasUnwatched ? C.coral : C.controlBorder,
                  borderRadius: 32,
                  padding: 2,
                }}
              >
                <UserAvatar
                  uri={group.author.avatar}
                  name={group.author.name}
                  size={50}
                  userId={group.author.id}
                />
              </View>
              <T
                variant="meta"
                numberOfLines={1}
                ellipsizeMode="tail"
                style={{ width: "100%", textAlign: "center", color: C.ink }}
              >
                {group.author.id === viewerId
                  ? "Your story"
                  : group.author.name.split(" ")[0]}
              </T>
            </Pressable>
          ))}
          {orderedGroups.length === 0 && (
            <T
              testID="home-stories-empty"
              variant="meta"
              style={{ color: C.secondary, maxWidth: 200 }}
            >
              No stories right now. Share a little of your day.
            </T>
          )}
          {rail.hasNextPage && (
            <Button
              title="More Stories"
              secondary
              loading={rail.isFetchingNextPage}
              disabled={rail.isFetching}
              onPress={() => void rail.fetchNextPage()}
            />
          )}
        </>
      )}
    </ScrollView>
  );
}
