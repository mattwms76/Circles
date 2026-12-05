import { StatusMessage } from "../../components/status-message";
import { d1Copy } from "../../lib/design-d1-copy";
import { d4Copy } from "../../lib/design-d4-copy";
import { SPACE } from "../../lib/ui-scales";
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
import { VirtualList } from "../../components/virtual-list";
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
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function HomeScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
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
            {t("feed.lessScrollingMoreBelonging")}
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
              {t("feed.yourDailyConnection")}
            </T>
          </View>
        </View>
        <Heading
          style={[s.title, { marginTop: 4, fontSize: width < 450 ? 28 : 31 }]}
        >
          {t("feed.yourWorldALittleCloser")}
          <T style={{ color: C.coral, fontSize: 31 }}>.</T>
        </Heading>
        <T
          style={{ color: C.muted, fontSize: 14, lineHeight: 21, marginTop: 2 }}
        >
          {t("feed.goodPeopleSharedPassionsRealMoments")}
        </T>
      </View>
      <OnboardingEntry />
      <StoriesRail
        key={storyViewerId ?? "guest"}
        viewerId={storyViewerId}
        ownName={
          storyViewerId === null ? t("feed.you") : user?.name || t("feed.you")
        }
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
        accessibilityLabel={t("feed.feedFilters")}
        style={[s.row, { gap: 7, flexWrap: "wrap", paddingBottom: 20 }]}
      >
        <Pill
          title={t("feed.forYou")}
          selected={filter === "for-you"}
          onPress={() => setFilter("for-you")}
          icon="sparkles-outline"
        />
        <Pill
          title={t("common.following")}
          selected={filter === "following"}
          onPress={() => setFilter("following")}
        />
        <Pill
          title={t("common.yourCircles")}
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
        <View style={{ alignItems: "center", gap: 12, paddingVertical: 32 }}>
          <Heading level={2}>{t("feed.aSmallPauseInTheConnection")}</Heading>
          <StatusMessage
            message={d1Copy("homeError")}
            tone="error"
            style={{ textAlign: "center" }}
          />
          <Button
            title={d1Copy("homeRetry")}
            loading={feedControls.retryPending}
            onPress={() => requestFeedRefresh(feed)}
          />
        </View>
      ) : feedDisplayState.kind === "empty" ? (
        <View style={{ gap: 8 }}>
          <Empty
            headingLevel={2}
            icon="leaf-outline"
            title={
              filter === "following"
                ? t("feed.followYourKindOfPeople")
                : filter === "circles"
                  ? t("feed.yourCircleStartsHere")
                  : t("feed.roomForYourFirstMoment")
            }
            text={
              filter === "following"
                ? t("feed.discoverCreatorsAndFollowThemTo")
                : filter === "circles"
                  ? t("feed.joinACircleToSeeWhat")
                  : t("feed.beTheFirstToShareSomething")
            }
            action={
              filter === "for-you"
                ? d4Copy("firstMoment")
                : filter === "circles"
                  ? t("feed.findACircle")
                  : t("feed.explore")
            }
            onAction={() => {
              if (filter === "for-you") {
                requireAuth(() => router.push("/create?mode=post"));
                return;
              }
              router.push(filter === "circles" ? "/circles" : "/discover");
            }}
          />
          {filter === "for-you" && (
            <Button
              title={t("feed.explore")}
              secondary
              onPress={() => router.push("/discover")}
              style={{ alignSelf: "center" }}
            />
          )}
        </View>
      ) : (
        <VirtualList
          data={feedItems}
          keyExtractor={(post) => String(post.id)}
          renderItem={(post) => <PostCard key={post.id} post={post} />}
        />
      )}
      {feedDisplayState.kind === "content" &&
        feedDisplayState.showRetainedError && (
          <View style={{ alignItems: "center", gap: 8, marginTop: 12 }}>
            <StatusMessage
              tone="error"
              style={{ textAlign: "center" }}
              message={
                feedDisplayState.retryMode === "next"
                  ? t("feed.weCouldntLoadMoreMomentsYour")
                  : t("feed.weCouldntRefreshMomentsYourLoaded")
              }
            />
            <Button
              title={
                feedDisplayState.retryMode === "next"
                  ? t("feed.retryLoadingMoreMoments")
                  : t("common.refreshMoments")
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
          title={t("feed.showMoreMoments")}
          secondary
          loading={feed.isFetchingNextPage}
          onPress={() => requestNextFeedPage(feed)}
          style={{ alignSelf: "center", marginVertical: 14 }}
        />
      ) : (
        feedControls.showEnd && (
          <View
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
              {d4Copy("feedEnd")}
            </T>
            {authState === "guest" && (
              <Button
                title={d4Copy("guestInvitation")}
                secondary
                onPress={() =>
                  requireAuth(() => router.push("/create?mode=post"))
                }
              />
            )}
          </View>
        )
      )}
    </AppShell>
  );
}
