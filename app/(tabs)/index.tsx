import { SPACE } from "../../lib/ui-scales";
import { keepHyphenatedWordsTogether } from "../../lib/text-wrapping";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";

import { resolvePagedDisplayState } from "../../lib/paged-display";
import {
  requestFeedRefresh,
  requestNextFeedPage,
  resolveFeedPagingControls,
} from "../../lib/feed-ui-helpers";
import {
  getA26CurrentAvatar,
  getA26LiveControlCopy,
  getA26OwnProfileQueryInput,
  shouldStackHomeIntro,
} from "../../lib/directory-ui";
import { AppShell } from "@/components/app-shell";
import { PostCard } from "@/components/post-card";
import { StoriesRail } from "@/components/stories-rail";
import { GraduationBanner } from "@/components/graduation-banner";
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
import { useHomeScreenData } from "../../hooks/server/use-home-screen-data";

export default function HomeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { user, authState, requireAuth } = useCircles();
  const storyViewerId =
    authState === "authenticated" ? (user?.id ?? null) : null;
  const [introWidth, setIntroWidth] = useState<number | null>(null);
  const stackIntro = shouldStackHomeIntro(introWidth);
  const [filter, setFilter] = useState<
    "for-you" | "following" | "circles" | "saved"
  >("for-you");
  const ownProfileInput = getA26OwnProfileQueryInput(user?.id);
  const { feed, myProfile, lives } = useHomeScreenData({
    filter,
    ownProfileInput,
  });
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
  const feedControls = resolveFeedPagingControls({
    displayState: feedDisplayState,
    hasNextPage: feed.hasNextPage,
    isFetching: feed.isFetching,
    isFetchingNextPage: feed.isFetchingNextPage,
  });
  const liveControlCopy = getA26LiveControlCopy({
    count: lives.data?.length,
    isLoading: lives.isLoading,
    isError: lives.isError,
  });
  const ownAvatar = getA26CurrentAvatar(
    storyViewerId ?? undefined,
    myProfile.isError ? undefined : myProfile.data,
  );
  return (
    <AppShell>
      <GraduationBanner />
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
      <StoriesRail
        key={storyViewerId ?? "guest"}
        viewerId={storyViewerId}
        ownName={storyViewerId === null ? "You" : user?.name || "You"}
        ownAvatar={ownAvatar}
        onAdd={() => requireAuth(() => router.push("/create?mode=story"))}
        onAuthor={(authorId) =>
          requireAuth(() => router.push(`/stories/${authorId}`))
        }
      />
      <View style={[s.divider, { marginBottom: 19 }]} />
      {/*
        These are a fixed set of four controls, so they wrap instead of scrolling. In a horizontal
        rail the fourth item sat 81px past a 390px viewport: "Live now" was almost entirely hidden
        and read as a broken, half-cut button. A rail also hides options from anyone who does not
        think to swipe. Wrapping keeps every control visible at every width, which matters more
        here than preserving a scroll gesture for four short labels.
      */}
      <View
        accessibilityLabel="Feed filters"
        style={[s.row, { gap: 7, flexWrap: "wrap", paddingBottom: 20 }]}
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
      </View>
      {feedDisplayState.kind === "loading" ? (
        <Loading />
      ) : feedDisplayState.kind === "error" ? (
        <Empty
          headingLevel={2}
          title="A small pause in the connection."
          text={feed.error?.message || "Check your connection and try again."}
          action="Reconnect"
          actionLoading={feedControls.retryPending}
          onAction={() => requestFeedRefresh(feed)}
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
              loading={feedControls.retryPending}
              onPress={() => {
                if (feedDisplayState.retryMode === "next") {
                  requestNextFeedPage(feed);
                  return;
                }
                requestFeedRefresh(feed);
              }}
              style={{ alignSelf: "center" }}
            />
          </View>
        )}
      {feedControls.showMore ? (
        <Button
          title="Show more moments"
          secondary
          loading={feed.isFetchingNextPage}
          onPress={() => requestNextFeedPage(feed)}
          style={{ alignSelf: "center", marginVertical: 14 }}
        />
      ) : (
        feedControls.showEnd && (
          <View
            accessible
            accessibilityLabel="End of feed. Example community content. Your own story starts with sign-in."
            style={{
              alignItems: "center",
              paddingVertical: SPACE[14],
              gap: SPACE[6],
            }}
          >
            <Icon name="leaf-outline" color="#A0AB91" size={20} />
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
        )
      )}
    </AppShell>
  );
}
