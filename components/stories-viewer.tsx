import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ActivityIndicator, AppState, Text, View } from "react-native";
import { useNavigation, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCircles } from "@/hooks/circles-context-core";
import { credentialAdmission } from "@/lib/credential-admission";
import {
  activeStoryItems,
  currentStoriesAuthors,
  currentStoriesPage,
  currentStoryWrite,
  initialStoryId,
  navigateStory,
  storyMonotonicNow,
  storyServerNow,
  storyViewerIdentity,
  survivingStoryId,
  type StoryClock,
} from "../lib/stories-viewer";
import type { ReportReason } from "../shared/safety-reasons";
import { type StoriesAuthorPage } from "../shared/stories";
import { useStoriesViewerData } from "../hooks/server/use-stories-viewer-data";
import { styles } from "./stories-viewer-styles";
import { StageButton, isAuthorityError } from "./stories-viewer-controls";
import { StoryPlayback } from "./stories-viewer-playback";
import { StoryVideoMedia } from "./stories-viewer-video";
import { t } from "../lib/i18n";

// Kept on this module's public surface for existing callers and tests.
export { StoryVideoMedia };

function admissionKey() {
  const snapshot = credentialAdmission.getSnapshot();
  return `${snapshot.admitted}:${snapshot.generation}`;
}
/** No protected media is mounted in loading, mismatch, error or signed-out states. */
function StoriesViewerState({
  message,
  onClose,
  onRetry,
  loading = false,
  onSignIn,
}: {
  message: string;
  onClose: () => void;
  onRetry?: () => void;
  loading?: boolean;
  onSignIn?: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.screen,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
      testID="stories-viewer-state"
    >
      <View style={styles.stateClose}>
        <StageButton label={t("stories.closeStories")} onPress={onClose}>
          {t("common.close")}
        </StageButton>
      </View>
      <View style={styles.stateContent}>
        {loading && (
          <ActivityIndicator
            color="#FFFFFF"
            accessibilityLabel={t("stories.loadingStories2")}
          />
        )}
        <Text accessibilityLiveRegion="polite" style={styles.statusText}>
          {message}
        </Text>
        {onRetry && (
          <StageButton label={t("stories.retryStories2")} onPress={onRetry}>
            {t("common.tryAgain")}
          </StageButton>
        )}
        {onSignIn && (
          <StageButton
            label={t("stories.signInToViewStories")}
            onPress={onSignIn}
          >
            {t("common.signIn")}
          </StageButton>
        )}
      </View>
    </View>
  );
}

export function StoriesViewer({
  authorId,
  requestedStoryId,
}: {
  authorId: number | null;
  requestedStoryId?: number | null;
}) {
  const { user, authLoading, showLogin } = useCircles();
  const router = useRouter();
  const navigation = useNavigation();
  const subscribeFocus = useCallback(
    (listener: () => void) => {
      const blur = navigation.addListener("blur", listener);
      const focus = navigation.addListener("focus", listener);
      return () => {
        blur();
        focus();
      };
    },
    [navigation],
  );
  const focused = useSyncExternalStore(
    subscribeFocus,
    () => navigation.isFocused(),
    () => false,
  );
  const admission = useSyncExternalStore(
    credentialAdmission.subscribe,
    admissionKey,
    admissionKey,
  );
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  }, [router]);
  if (!focused)
    return (
      <StoriesViewerState
        message={t("stories.storiesPaused")}
        onClose={close}
      />
    );
  if (authLoading)
    return (
      <StoriesViewerState
        message={t("stories.checkingYourSession")}
        loading
        onClose={close}
      />
    );
  if (!authorId)
    return (
      <StoriesViewerState
        message={t("stories.thisStoryLinkIsNotAvailable")}
        onClose={close}
      />
    );
  if (!user || !admission.startsWith("true:"))
    return (
      <StoriesViewerState
        message={t("stories.signInToViewStories2")}
        onClose={close}
        onSignIn={showLogin}
      />
    );
  return (
    <StoriesViewerInstance
      key={`${storyViewerIdentity(user.id, authorId)}:${requestedStoryId ?? "start"}:${admission}`}
      viewerId={user.id}
      authorId={authorId}
      requestedStoryId={requestedStoryId}
      generation={Number(admission.split(":")[1])}
      onClose={close}
    />
  );
}

function StoriesViewerInstance({
  viewerId,
  authorId,
  requestedStoryId,
  generation,
  onClose,
}: {
  viewerId: number;
  authorId: number;
  requestedStoryId?: number | null;
  generation: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const { utils, status, enabled, author, rail, watch, remove, report } =
    useStoriesViewerData({ viewerId, authorId });
  const mounted = useRef(false);
  const leaving = useRef(false);
  const needsResumeAuthorization = useRef(AppState.currentState !== "active");
  const [resumePending, setResumePending] = useState(
    AppState.currentState !== "active",
  );
  const [scopeError, setScopeError] = useState(false);
  const [navigating, setNavigating] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const sameScope = useCallback(
    () =>
      mounted.current &&
      !leaving.current &&
      navigation.isFocused() &&
      credentialAdmission.isGenerationAdmitted(generation),
    [generation, navigation],
  );
  const current = useCallback(
    () => sameScope() && !needsResumeAuthorization.current,
    [sameScope],
  );
  const refetchStatus = status.refetch;
  const refetchAuthor = author.refetch;
  const refetchRail = rail.refetch;
  const refreshCurrent = useCallback(async () => {
    if (!sameScope()) return;
    const [freshStatus, freshAuthor] = await Promise.all([
      refetchStatus(),
      refetchAuthor(),
      refetchRail(),
    ]);
    if (!sameScope()) return;
    const confirmed =
      !freshStatus.isError &&
      freshStatus.data?.ready === true &&
      !freshAuthor.isError &&
      !!currentStoriesPage(freshAuthor.data, viewerId, authorId, true);
    const backgrounded = AppState.currentState !== "active";
    needsResumeAuthorization.current = !confirmed || backgrounded;
    setResumePending(backgrounded);
  }, [
    refetchAuthor,
    authorId,
    refetchRail,
    sameScope,
    refetchStatus,
    viewerId,
  ]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        needsResumeAuthorization.current = true;
        setResumePending(true);
      } else {
        needsResumeAuthorization.current = true;
        setResumePending(true);
        void refreshCurrent();
      }
    });
    return () => subscription.remove();
  }, [refreshCurrent]);
  const closeViewer = () => {
    leaving.current = true;
    onClose();
  };
  const page = currentStoriesPage(
    author.data,
    viewerId,
    authorId,
    enabled &&
      author.isFetchedAfterMount &&
      !author.isError &&
      !author.isFetching &&
      !scopeError &&
      !resumePending &&
      !navigating,
  );
  const authorIds = currentStoriesAuthors(
    !rail.isError && rail.isFetchedAfterMount ? rail.data?.pages : undefined,
    viewerId,
  );

  const retry = async () => {
    if (!sameScope()) return;
    setScopeError(false);
    const ready = await status.refetch();
    if (!sameScope()) return;
    if (!ready.isError && ready.data?.ready) await refreshCurrent();
  };
  const goAuthor = async (direction: -1 | 1) => {
    if (!current()) return;
    if (!rail.isFetchedAfterMount || (rail.isFetching && !rail.data)) return;
    let ids = authorIds;
    let hasMore = rail.hasNextPage;
    let target = navigateStory([], 0, ids, authorId, direction, true);
    if (
      target.kind === "end" &&
      direction === 1 &&
      hasMore &&
      !rail.isFetchingNextPage
    ) {
      setNavigating(true);
      try {
        const result = await rail.fetchNextPage();
        if (!current()) return;
        if (result.isError) {
          setNavigating(false);
          return;
        }
        ids = currentStoriesAuthors(result.data?.pages, viewerId);
        hasMore = result.hasNextPage;
        target = navigateStory([], 0, ids, authorId, direction, true);
      } finally {
        if (current()) setNavigating(false);
      }
    }
    if (!current()) return;
    if (target.kind === "author") {
      setNavigating(true);
      leaving.current = true;
      router.replace({
        pathname: "/stories/[authorId]",
        params: { authorId: String(target.authorId) },
      });
    } else if (direction === 1 && !rail.isError && !hasMore) closeViewer();
  };
  const markViewed = async (storyId: number): Promise<void> => {
    if (!current() || !page) throw new Error("Story scope changed.");
    try {
      const result = await watch.mutateAsync({
        viewerScope: viewerId,
        storyId,
      });
      if (!current()) throw new Error("Story scope changed.");
      if (!currentStoryWrite(result, viewerId, storyId)) {
        setScopeError(true);
        throw new Error("Story scope changed.");
      }
      // Durable acknowledgement only; never mark the next/prefetched story.
      utils.stories.author.setData(
        { viewerScope: viewerId, authorId },
        (cached) =>
          cached?.viewerId === viewerId && cached.author.id === authorId
            ? {
                ...cached,
                items: cached.items.map((item) =>
                  item.id === storyId ? { ...item, watched: true } : item,
                ),
              }
            : cached,
      );
      void utils.stories.rail
        .invalidate({ viewerScope: viewerId })
        .catch(() => undefined);
    } catch (error) {
      if (current() && isAuthorityError(error)) setScopeError(true);
      throw error;
    }
  };
  const reportStory = async (
    storyId: number,
    reason: ReportReason,
  ): Promise<void> => {
    if (
      !current() ||
      !page ||
      viewerId === page.author.id ||
      !page.items.some((item) => item.id === storyId)
    )
      throw new Error("Story scope changed.");
    try {
      await report.mutateAsync({
        targetType: "story",
        targetId: storyId,
        reason,
        viewerScope: viewerId,
      });
      if (!current()) throw new Error("Story scope changed.");
    } catch (error) {
      if (current() && isAuthorityError(error)) setScopeError(true);
      throw error;
    }
  };
  const deleteStory = async (storyId: number): Promise<void> => {
    if (!current() || !page || viewerId !== page.author.id)
      throw new Error("Story scope changed.");
    try {
      const result = await remove.mutateAsync({
        viewerScope: viewerId,
        storyId,
      });
      if (!current()) throw new Error("Story scope changed.");
      if (!currentStoryWrite(result, viewerId, storyId)) {
        setScopeError(true);
        throw new Error("Story scope changed.");
      }
      utils.stories.author.setData(
        { viewerScope: viewerId, authorId },
        (cached) =>
          cached?.viewerId === viewerId && cached.author.id === authorId
            ? {
                ...cached,
                items: cached.items.filter((item) => item.id !== storyId),
              }
            : cached,
      );
      void utils.stories.rail
        .invalidate({ viewerScope: viewerId })
        .catch(() => undefined);
      void utils.stories.author
        .invalidate({ viewerScope: viewerId, authorId })
        .catch(() => undefined);
    } catch (error) {
      if (current() && isAuthorityError(error)) setScopeError(true);
      throw error;
    }
  };

  if (
    scopeError ||
    author.isError ||
    status.isError ||
    (rail.isError && isAuthorityError(rail.error)) ||
    (rail.isFetchedAfterMount &&
      !rail.isFetching &&
      rail.data?.pages.some(
        (entry) => entry.viewerId !== viewerId || !entry.ready,
      )) ||
    (author.isFetchedAfterMount &&
      !author.isFetching &&
      author.data &&
      !currentStoriesPage(author.data, viewerId, authorId, true))
  )
    return (
      <StoriesViewerState
        message={t("stories.weCouldntConfirmAccessToThese")}
        onClose={closeViewer}
        onRetry={() => void retry()}
      />
    );
  if (
    status.isFetchedAfterMount &&
    !status.isFetching &&
    status.data?.ready === false
  )
    return (
      <StoriesViewerState
        message={t("stories.storiesAreNotAvailableYet")}
        onClose={closeViewer}
        onRetry={() => void retry()}
      />
    );
  if (!page)
    return (
      <StoriesViewerState
        message={
          navigating
            ? t("stories.openingTheNextStories")
            : t("stories.loadingStories3")
        }
        loading
        onClose={closeViewer}
      />
    );
  return (
    <AuthorPlayback
      key={page.serverTime}
      page={page}
      viewerId={viewerId}
      requestedStoryId={requestedStoryId}
      authorIds={authorIds}
      onAuthor={(direction) => void goAuthor(direction)}
      canNextAuthor={
        (authorIds.indexOf(authorId) >= 0 &&
          authorIds.indexOf(authorId) < authorIds.length - 1) ||
        rail.hasNextPage === true
      }
      railError={rail.isError}
      onRetryRail={() => void rail.refetch()}
      isCurrent={current}
      onClose={closeViewer}
      onWatch={markViewed}
      onDelete={deleteStory}
      onReport={reportStory}
    />
  );
}

function AuthorPlayback({
  page,
  viewerId,
  requestedStoryId,
  authorIds,
  onAuthor,
  canNextAuthor,
  railError,
  onRetryRail,
  isCurrent,
  onClose,
  onWatch,
  onDelete,
  onReport,
}: {
  page: StoriesAuthorPage;
  viewerId: number;
  requestedStoryId?: number | null;
  authorIds: number[];
  onAuthor: (direction: -1 | 1) => void;
  canNextAuthor: boolean;
  railError: boolean;
  onRetryRail: () => void;
  isCurrent: () => boolean;
  onClose: () => void;
  onWatch: (storyId: number) => Promise<void>;
  onDelete: (storyId: number) => Promise<void>;
  onReport: (storyId: number, reason: ReportReason) => Promise<void>;
}) {
  // A durable watch cache update keeps serverTime unchanged and must not rewind expiry.
  const [clock] = useState<StoryClock>(() => ({
    serverMs: Date.parse(page.serverTime),
    monotonicMs: storyMonotonicNow(),
  }));
  const [now, setNow] = useState(() =>
    storyServerNow(clock, storyMonotonicNow()),
  );
  const [selected, setSelected] = useState(() =>
    initialStoryId(
      activeStoryItems(page.items, now),
      viewerId,
      page.author.id,
      requestedStoryId,
    ),
  );
  useEffect(() => {
    const refresh = () => setNow(storyServerNow(clock, storyMonotonicNow()));
    const timer = setInterval(refresh, 100);
    const subscription = AppState.addEventListener("change", refresh);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [clock]);
  const active = activeStoryItems(page.items, now);
  const currentId = survivingStoryId(page.items, active, selected);
  const story = active.find((item) => item.id === currentId);
  const move = useCallback(
    (direction: -1 | 1, authorsOnly = false) => {
      if (!isCurrent()) return;
      const currentActive = activeStoryItems(
        page.items,
        storyServerNow(clock, storyMonotonicNow()),
      );
      const id = survivingStoryId(page.items, currentActive, selected);
      const target = navigateStory(
        currentActive,
        id ?? 0,
        authorIds,
        page.author.id,
        direction,
        authorsOnly,
      );
      if (target.kind === "story") setSelected(target.storyId);
      else onAuthor(direction);
    },
    [
      authorIds,
      clock,
      isCurrent,
      onAuthor,
      page.author.id,
      page.items,
      selected,
    ],
  );
  if (!story)
    return (
      <StoriesViewerState
        message={t("stories.theseStoriesHaveExpiredOrAre")}
        onClose={onClose}
        onRetry={onRetryRail}
      />
    );
  return (
    <StoryPlayback
      key={`${viewerId}:${page.author.id}:${story.id}`}
      story={story}
      page={page}
      active={active}
      clock={clock}
      viewerId={viewerId}
      canPrevious={
        active[0]?.id !== story.id || authorIds.indexOf(page.author.id) > 0
      }
      canPreviousAuthor={authorIds.indexOf(page.author.id) > 0}
      canNextAuthor={canNextAuthor}
      railError={railError}
      onRetryRail={onRetryRail}
      onNavigate={move}
      onClose={onClose}
      onWatch={onWatch}
      onDelete={onDelete}
      onReport={onReport}
      isCurrent={isCurrent}
    />
  );
}
