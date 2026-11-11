import { SPACE } from "../../lib/ui-scales";
import { keepHyphenatedWordsTogether } from "../../lib/text-wrapping";
import { useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";
import { trpc } from "@/lib/trpc";
import { resolvePagedDisplayState } from "../../lib/a26-paged-display";
import {
  getA26CurrentAvatar,
  getA26LiveControlCopy,
  getA26MomentsRailState,
  getA26OwnProfileQueryInput,
  HOME_MOMENT_TILE_WIDTH,
  shouldStackHomeIntro,
} from "../../lib/a26-directory-ui";
import { AppShell } from "@/components/app-shell";
import { PostCard } from "@/components/post-card";
import { UserAvatar } from "@/components/user-avatar";
import {
  Heading,
  Button,
  C,
  Empty,
  Icon,
  Loading,
  Pill,
  s,
  T,
} from "@/components/circles-ui";
import { useCircles } from "@/hooks/circles-context";
import { OnboardingEntry } from "@/components/onboarding-entry";

export default function HomeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { user, requireAuth } = useCircles();
  const [introWidth, setIntroWidth] = useState<number | null>(null);
  const stackIntro = shouldStackHomeIntro(introWidth);
  const [filter, setFilter] = useState<
    "for-you" | "following" | "circles" | "saved"
  >("for-you");
  const feed = trpc.social.feedPage.useInfiniteQuery(
    { filter, limit: 20 },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const profiles = trpc.social.profilesPage.useQuery({ limit: 6 });
  const ownProfileInput = getA26OwnProfileQueryInput(user?.id);
  const myProfile = trpc.social.profile.useQuery(ownProfileInput, {
    enabled: ownProfileInput !== undefined,
  });
  const lives = trpc.live.list.useQuery({});
  const feedItems = feed.data?.pages.flatMap((page) => page.items) ?? [];
  const feedDisplayState = resolvePagedDisplayState({
    isLoading: feed.isLoading,
    isError: feed.isError,
    hasContent: feedItems.length > 0 || !!feed.hasNextPage,
    isFetchingNextPage: feed.isFetchingNextPage,
    isFetchNextPageError: feed.isFetchNextPageError,
    isRefetchError: feed.isRefetchError,
    error: feed.error,
  });
  const momentsRailState = getA26MomentsRailState({
    isLoading: profiles.isLoading,
    isError: profiles.isError,
    itemCount: profiles.data?.items.length ?? 0,
  });
  const liveControlCopy = getA26LiveControlCopy({
    count: lives.data?.length,
    isLoading: lives.isLoading,
    isError: lives.isError,
  });
  const ownAvatar = getA26CurrentAvatar(user?.id, myProfile.data);
  return (
    <AppShell>
      <View
        onLayout={(event) => setIntroWidth(event.nativeEvent.layout.width)}
        style={{ gap: SPACE[6] }}
      >
        <View
          style={[
            s.between,
            {
              flexDirection: stackIntro ? "column" : "row",
              alignItems: stackIntro ? "flex-start" : "center",
              gap: SPACE[8],
            },
          ]}
        >
          <T variant="eyebrow" style={{ color: C.secondary }}>
            LESS SCROLLING. MORE BELONGING.
          </T>
          <View style={[s.row, { gap: SPACE[6], flexShrink: 0 }]}>
            <View
              style={{
                width: 5,
                height: 5,
                borderRadius: 3,
                backgroundColor: C.green,
              }}
            />
            <T variant="meta" style={{ color: C.secondary }}>
              Your daily connection
            </T>
          </View>
        </View>
        <Heading
          style={[s.title, { marginTop: 4, fontSize: width < 450 ? 28 : 31 }]}
        >
          Your world, a little closer
          <T style={{ color: C.coral, fontSize: 31 }}>.</T>
        </Heading>
        <T
          style={{ color: C.muted, fontSize: 14, lineHeight: 21, marginTop: 2 }}
        >
          Good people. Shared passions. Real moments.
        </T>
      </View>
      <OnboardingEntry />
      <ScrollView
        showsVerticalScrollIndicator={false}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityLabel="Moments from people you may know"
        accessibilityHint="Swipe sideways to browse more moments"
        style={{ marginTop: 23, marginBottom: 21 }}
        contentContainerStyle={{ gap: SPACE[16], paddingRight: SPACE[20] }}
      >
        <Pressable
          onPress={() => requireAuth(() => router.push("/create"))}
          accessibilityRole="button"
          accessibilityLabel="Create your moment"
          style={{
            alignItems: "center",
            gap: SPACE[6],
            width: HOME_MOMENT_TILE_WIDTH,
            flexShrink: 0,
            minHeight: 75,
          }}
        >
          <View>
            <UserAvatar
              uri={ownAvatar}
              name={user?.name || "You"}
              size={54}
              userId={user?.id}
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
            Your moment
          </T>
        </Pressable>
        {momentsRailState === "loading" ? (
          <T
            testID="home-moments-loading"
            style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}
          >
            Finding people to know…
          </T>
        ) : momentsRailState === "error" ? (
          <View testID="home-moments-error" style={{ gap: 7, minWidth: 190 }}>
            <T
              accessibilityRole="alert"
              style={{ fontSize: 12, lineHeight: 18 }}
            >
              We couldn’t load people to know. Your moment tools are still
              available.
            </T>
            <Button
              title="Try again"
              secondary
              onPress={() => {
                void profiles.refetch();
              }}
              style={{ alignSelf: "flex-start", paddingHorizontal: 12 }}
            />
          </View>
        ) : momentsRailState === "empty" ? (
          <T
            testID="home-moments-empty"
            style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}
          >
            No new people to know right now.
          </T>
        ) : (
          profiles.data?.items.map((profile) => (
            <Pressable
              key={profile.id}
              onPress={() => router.push(`/person/${profile.id}`)}
              accessibilityRole="button"
              accessibilityLabel={`Open profile for ${profile.name}`}
              style={{
                alignItems: "center",
                gap: SPACE[6],
                width: HOME_MOMENT_TILE_WIDTH,
                flexShrink: 0,
                minHeight: 72,
              }}
            >
              <UserAvatar
                uri={profile.avatar}
                name={profile.name}
                size={50}
                ring
                userId={profile.id}
              />
              <T
                variant="meta"
                numberOfLines={1}
                ellipsizeMode="tail"
                style={{ width: "100%", textAlign: "center", color: C.ink }}
              >
                {profile.name.split(" ")[0]}
              </T>
            </Pressable>
          ))
        )}
      </ScrollView>
      <View style={[s.divider, { marginBottom: 19 }]} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityLabel="Feed filters"
        accessibilityHint="Swipe sideways to choose another feed filter"
        contentContainerStyle={{ gap: 7, paddingBottom: 20, paddingRight: 20 }}
      >
        <Pill
          title="For you"
          selected={filter === "for-you"}
          onPress={() => setFilter("for-you")}
          icon="sparkles-outline"
        />
        <Pill
          title="Following"
          selected={filter === "following"}
          onPress={() => setFilter("following")}
        />
        <Pill
          title="Your circles"
          selected={filter === "circles"}
          onPress={() => setFilter("circles")}
        />
        <Pressable
          onPress={() => router.push("/live")}
          accessibilityRole="button"
          accessibilityLabel={liveControlCopy.accessibilityLabel}
          style={[
            s.row,
            {
              minHeight: 44,
              paddingHorizontal: 11,
              gap: 6,
              justifyContent: "center",
            },
          ]}
        >
          <View
            style={{
              width: 6,
              height: 6,
              backgroundColor: C.coral,
              borderRadius: 4,
            }}
          />
          <T style={{ fontSize: 12, lineHeight: 18, fontWeight: "600" }}>
            {liveControlCopy.visibleText}
          </T>
        </Pressable>
      </ScrollView>
      {feedDisplayState.kind === "loading" ? (
        <Loading />
      ) : feedDisplayState.kind === "error" ? (
        <Empty
          headingLevel={2}
          title="A small pause in the connection."
          text={feed.error?.message || "Check your connection and try again."}
          action="Reconnect"
          onAction={() => {
            void feed.refetch();
          }}
        />
      ) : feedDisplayState.kind === "empty" ? (
        <Empty
          headingLevel={2}
          icon="leaf-outline"
          title={
            filter === "following"
              ? "Follow your kind of people."
              : filter === "circles"
                ? "Your circle starts here."
                : "Room for your first moment."
          }
          text={
            filter === "following"
              ? "Discover creators and follow them to bring their posts here."
              : filter === "circles"
                ? "Join a circle to see what your community is sharing."
                : "Be the first to share something that brings people together."
          }
          action={filter === "circles" ? "Find a circle" : "Explore"}
          onAction={() =>
            router.push(filter === "circles" ? "/circles" : "/discover")
          }
        />
      ) : (
        feedItems.map((post) => <PostCard key={post.id} post={post} />)
      )}
      {feedDisplayState.kind === "content" &&
        feedDisplayState.showRetainedError && (
          <View style={{ alignItems: "center", gap: 8, marginTop: 12 }}>
            <T
              accessibilityRole="alert"
              style={{ fontSize: 12, lineHeight: 18, textAlign: "center" }}
            >
              {feedDisplayState.retryMode === "next"
                ? "We couldn’t load more moments. Your loaded moments are still here."
                : "We couldn’t refresh moments. Your loaded moments are still here."}
            </T>
            <Button
              title={
                feedDisplayState.retryMode === "next"
                  ? "Retry loading more moments"
                  : "Refresh moments"
              }
              secondary
              onPress={() => {
                if (feedDisplayState.retryMode === "next") {
                  void feed.fetchNextPage();
                  return;
                }
                void feed.refetch();
              }}
              style={{ alignSelf: "center" }}
            />
          </View>
        )}
      {feedDisplayState.kind === "content" &&
        (feed.hasNextPage ? (
          <Button
            title="Show more moments"
            secondary
            loading={feed.isFetchingNextPage}
            onPress={() => void feed.fetchNextPage()}
            style={{ alignSelf: "center", marginVertical: 14 }}
          />
        ) : (
          <View
            accessible
            accessibilityLabel="End of feed. Example community content. Your own story starts with sign-in."
            style={{
              alignItems: "center",
              paddingVertical: SPACE[14],
              gap: SPACE[6],
            }}
          >
            <Icon name="leaf-outline" color={C.secondary} size={20} />
            <T
              variant="meta"
              style={{ color: C.secondary, textAlign: "center" }}
            >
              You’re all caught up. Go make a moment.
            </T>
            <T
              variant="caption"
              style={{
                color: C.secondary,
                textAlign: "center",
                width: "100%",
                maxWidth: 330,
              }}
            >
              {keepHyphenatedWordsTogether(
                "Example community content · Your own story starts with sign-in.",
              )}
            </T>
          </View>
        ))}
    </AppShell>
  );
}
