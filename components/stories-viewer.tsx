import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from "react-native";
import { useNavigation, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useEvent, useEventListener } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { Image, useMediaSource } from "@/components/media-image";
import { UserAvatar } from "@/components/user-avatar";
import { useCircles } from "@/hooks/circles-context-core";
import { trpc } from "@/lib/trpc";
import { credentialAdmission } from "@/lib/sec27-credential-admission";
import { C } from "@/lib/circles-theme";
import {
  activeStoryItems,
  createStoryDisplayLedger,
  currentStoriesAuthors,
  currentStoriesPage,
  currentStoryWrite,
  initialStoryId,
  navigateStory,
  observeStoryDisplay,
  storyMonotonicNow,
  storyPlaybackDuration,
  storyServerNow,
  storySwipeDirection,
  storyViewerIdentity,
  survivingStoryId,
  type StoryClock,
} from "../lib/stories-viewer";
import {
  STORY_RAIL_PAGE_SIZE,
  type StoriesAuthorPage,
  type StoryItem,
} from "../shared/stories";

function admissionKey() {
  const snapshot = credentialAdmission.getSnapshot();
  return `${snapshot.admitted}:${snapshot.generation}`;
}
function isAuthorityError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("data" in error)) return false;
  const data = error.data;
  return (
    !!data &&
    typeof data === "object" &&
    "code" in data &&
    ["UNAUTHORIZED", "FORBIDDEN", "PRECONDITION_FAILED"].includes(
      String(data.code),
    )
  );
}

function StageButton({
  label,
  onPress,
  disabled = false,
  children,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{children ?? label}</Text>
    </Pressable>
  );
}

/** No protected media is mounted in loading, mismatch, error or signed-out states. */
export function StoriesViewerState({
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
        <StageButton label="Close stories" onPress={onClose}>
          Close
        </StageButton>
      </View>
      <View style={styles.stateContent}>
        {loading && (
          <ActivityIndicator
            color="#FFFFFF"
            accessibilityLabel="Loading stories"
          />
        )}
        <Text accessibilityLiveRegion="polite" style={styles.statusText}>
          {message}
        </Text>
        {onRetry && (
          <StageButton label="Retry stories" onPress={onRetry}>
            Try again
          </StageButton>
        )}
        {onSignIn && (
          <StageButton label="Sign in to view stories" onPress={onSignIn}>
            Sign in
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
    return <StoriesViewerState message="Stories paused." onClose={close} />;
  if (authLoading)
    return (
      <StoriesViewerState
        message="Checking your session…"
        loading
        onClose={close}
      />
    );
  if (!authorId)
    return (
      <StoriesViewerState
        message="This story link is not available."
        onClose={close}
      />
    );
  if (!user || !admission.startsWith("true:"))
    return (
      <StoriesViewerState
        message="Sign in to view stories."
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
  const utils = trpc.useUtils();
  const mounted = useRef(false);
  const leaving = useRef(false);
  const needsResumeAuthorization = useRef(AppState.currentState !== "active");
  const [resumePending, setResumePending] = useState(
    AppState.currentState !== "active",
  );
  const [scopeError, setScopeError] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const status = trpc.stories.status.useQuery(undefined, {
    refetchOnMount: "always",
    retry: false,
    staleTime: 0,
  });
  const enabled =
    status.isFetchedAfterMount &&
    !status.isError &&
    !status.isFetching &&
    status.data?.ready === true;
  const author = trpc.stories.author.useQuery(
    { viewerScope: viewerId, authorId },
    { enabled, refetchOnMount: "always", retry: false, staleTime: 0 },
  );
  const rail = trpc.stories.rail.useInfiniteQuery(
    { viewerScope: viewerId, limit: STORY_RAIL_PAGE_SIZE },
    {
      enabled,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    },
  );
  const watch = trpc.stories.watch.useMutation();
  const remove = trpc.stories.delete.useMutation();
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
        message="We couldn’t confirm access to these stories. Refresh to try again."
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
        message="Stories are not available yet."
        onClose={closeViewer}
        onRetry={() => void retry()}
      />
    );
  if (!page)
    return (
      <StoriesViewerState
        message={navigating ? "Opening the next stories…" : "Loading stories…"}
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
        message="These stories have expired or are no longer available."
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
      isCurrent={isCurrent}
    />
  );
}

type MediaReadiness = { ready: boolean; error: boolean; durationMs: number };
function StoryPlayback({
  story,
  page,
  active,
  clock,
  viewerId,
  canPrevious,
  canPreviousAuthor,
  canNextAuthor,
  railError,
  onRetryRail,
  onNavigate,
  onClose,
  onWatch,
  onDelete,
  isCurrent,
}: {
  story: StoryItem;
  page: StoriesAuthorPage;
  active: StoryItem[];
  clock: StoryClock;
  viewerId: number;
  canPrevious: boolean;
  canPreviousAuthor: boolean;
  canNextAuthor: boolean;
  railError: boolean;
  onRetryRail: () => void;
  onNavigate: (direction: -1 | 1, authorsOnly?: boolean) => void;
  onClose: () => void;
  onWatch: (storyId: number) => Promise<void>;
  onDelete: (storyId: number) => Promise<void>;
  isCurrent: () => boolean;
}) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [readiness, setReadiness] = useState<MediaReadiness>({
    ready: story.mediaType === "text",
    error: false,
    durationMs: storyPlaybackDuration(story.mediaType),
  });
  const [laidOut, setLaidOut] = useState(false);
  const [held, setHeld] = useState(false);
  const [paused, setPaused] = useState(false);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const [retry, setRetry] = useState(0);
  const [visibleMs, setVisibleMs] = useState(0);
  const [watchState, setWatchState] = useState<
    "idle" | "pending" | "success" | "error"
  >(story.watched ? "success" : "idle");
  const [deleteState, setDeleteState] = useState<
    "idle" | "confirm" | "pending" | "error"
  >("idle");
  const mounted = useRef(false);
  const runtime = useRef({
    ready: story.mediaType === "text",
    laidOut: false,
    held: false,
    paused: false,
    deleting: false,
    deletePending: false,
    closed: false,
    ended: false,
    durationMs: storyPlaybackDuration(story.mediaType),
    advanced: false,
  });
  const ledger = useRef(
    createStoryDisplayLedger(
      storyMonotonicNow(),
      storyServerNow(clock, storyMonotonicNow()),
    ),
  );
  const watching = useRef(story.watched ? "success" : "idle");
  const longPress = useRef(false);
  const current = useCallback(
    () => mounted.current && !runtime.current.closed && isCurrent(),
    [isCurrent],
  );
  const acknowledge = useCallback(async () => {
    if (
      !current() ||
      !ledger.current.qualified ||
      watching.current === "pending" ||
      watching.current === "success"
    )
      return;
    watching.current = "pending";
    setWatchState("pending");
    try {
      await onWatch(story.id);
      if (current()) {
        watching.current = "success";
        setWatchState("success");
      }
    } catch {
      if (current()) {
        watching.current = "error";
        setWatchState("error");
      }
    }
  }, [current, onWatch, story.id]);
  const observe = useCallback(
    (forceStop = false, allowAdvance = false) => {
      if (!mounted.current) return;
      const time = storyMonotonicNow();
      const state = runtime.current;
      const eligible =
        !forceStop &&
        current() &&
        AppState.currentState === "active" &&
        state.ready &&
        state.laidOut &&
        !state.held &&
        !state.paused &&
        !state.deleting;
      ledger.current = observeStoryDisplay(ledger.current, {
        monotonicMs: time,
        serverMs: storyServerNow(clock, time),
        expiresAt: story.expiresAt,
        eligible,
      });
      setVisibleMs(ledger.current.visibleMs);
      if (ledger.current.qualified && watching.current === "idle")
        void acknowledge();
      const mayAdvance =
        !forceStop &&
        current() &&
        AppState.currentState === "active" &&
        !state.held &&
        !state.paused &&
        !state.deleting;
      if (
        allowAdvance &&
        mayAdvance &&
        (state.ended ||
          (eligible && ledger.current.visibleMs >= state.durationMs)) &&
        !state.advanced &&
        watching.current !== "pending" &&
        watching.current !== "error"
      ) {
        state.advanced = true;
        onNavigate(1);
      }
    },
    [acknowledge, clock, current, onNavigate, story.expiresAt],
  );
  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener("change", (state) => {
      observe(state !== "active");
      setForeground(state === "active");
    });
    const blur = navigation.addListener("blur", () => observe(true));
    const focus = navigation.addListener("focus", () => observe());
    const timer = setInterval(() => observe(false, true), 50);
    observe();
    return () => {
      mounted.current = false;
      ledger.current.running = false;
      clearInterval(timer);
      subscription.remove();
      blur();
      focus();
    };
  }, [navigation, observe]);
  const setMedia = useCallback(
    (next: MediaReadiness) => {
      observe();
      runtime.current.ready = next.ready;
      runtime.current.durationMs = next.durationMs;
      setReadiness(next);
      observe();
    },
    [observe],
  );
  const videoEnded = useCallback(() => {
    observe();
    runtime.current.ended = true;
    runtime.current.ready = false;
    observe();
  }, [observe]);
  const close = () => {
    observe(true);
    runtime.current.closed = true;
    onClose();
  };
  const hold = (value: boolean) => {
    observe();
    runtime.current.held = value;
    setHeld(value);
    observe();
  };
  const togglePause = () => {
    observe();
    runtime.current.paused = !runtime.current.paused;
    setPaused(runtime.current.paused);
    observe();
  };
  const retryMedia = () => {
    setMedia({
      ready: false,
      error: false,
      durationMs: storyPlaybackDuration(story.mediaType),
    });
    setRetry((value) => value + 1);
  };
  const requestDelete = () => {
    if (viewerId !== page.author.id || !current() || runtime.current.deleting)
      return;
    observe();
    runtime.current.deleting = true;
    setDeleteState("confirm");
    observe();
    const cancel = () => {
      if (!current()) return;
      if (runtime.current.deletePending) return;
      runtime.current.deleting = false;
      setDeleteState("idle");
      observe();
    };
    const confirm = async () => {
      if (!current()) return;
      runtime.current.deletePending = true;
      setDeleteState("pending");
      try {
        await onDelete(story.id);
      } catch {
        if (current()) {
          runtime.current.deletePending = false;
          runtime.current.deleting = false;
          setDeleteState("error");
          observe();
        }
      }
    };
    if (Platform.OS === "web" && typeof window !== "undefined") {
      if (
        window.confirm(
          "Delete this story? It will no longer be visible to anyone.",
        )
      )
        void confirm();
      else cancel();
    } else
      Alert.alert(
        "Delete story?",
        "It will no longer be visible to anyone.",
        [
          { text: "Cancel", style: "cancel", onPress: cancel },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => void confirm(),
          },
        ],
        { cancelable: true, onDismiss: cancel },
      );
  };
  const gestureStart = useRef({ x: 0, y: 0 });
  const touchStart = (event: GestureResponderEvent) => {
    gestureStart.current = {
      x: event.nativeEvent.pageX,
      y: event.nativeEvent.pageY,
    };
    hold(true);
  };
  const shouldSwipe = (event: GestureResponderEvent) => {
    const dx = event.nativeEvent.pageX - gestureStart.current.x;
    const dy = event.nativeEvent.pageY - gestureStart.current.y;
    return Math.abs(dx) > 15 && Math.abs(dx) > Math.abs(dy) * 1.3;
  };
  const panGrant = useCallback(() => {
    observe();
    runtime.current.held = true;
    setHeld(true);
    observe();
  }, [observe]);
  const panRelease = useCallback(
    (event: GestureResponderEvent) => {
      observe();
      runtime.current.held = false;
      setHeld(false);
      const direction = storySwipeDirection(
        event.nativeEvent.pageX - gestureStart.current.x,
        event.nativeEvent.pageY - gestureStart.current.y,
      );
      if (direction && current() && !runtime.current.deleting)
        onNavigate(direction, true);
      else observe();
    },
    [current, observe, onNavigate],
  );
  const panTerminate = useCallback(() => {
    runtime.current.held = false;
    setHeld(false);
    observe();
  }, [observe]);
  const index = active.findIndex((item) => item.id === story.id);
  const playbackPaused =
    !foreground ||
    paused ||
    held ||
    deleteState === "confirm" ||
    deleteState === "pending" ||
    !laidOut;
  const nextDisabled = deleteState === "pending";
  return (
    <View
      style={[
        styles.screen,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
      testID="stories-viewer"
    >
      <View style={styles.top}>
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Story ${index + 1} of ${active.length}`}
          accessibilityValue={{
            min: 0,
            max: 100,
            now: Math.min(
              100,
              Math.round((visibleMs / readiness.durationMs) * 100),
            ),
          }}
          style={styles.segments}
        >
          {active.map((item, position) => (
            <View key={item.id} style={styles.segment}>
              <View
                style={[
                  styles.segmentFill,
                  {
                    width: `${position < index ? 100 : position === index ? Math.min(100, (visibleMs / readiness.durationMs) * 100) : 0}%`,
                  },
                ]}
              />
            </View>
          ))}
        </View>
        <View style={styles.header}>
          <UserAvatar
            userId={page.author.id}
            name={page.author.name}
            uri={page.author.avatar}
            size={40}
          />
          <View style={styles.authorCopy}>
            <Text style={styles.authorName}>{page.author.name}</Text>
            <Text style={styles.subtle}>
              {index + 1} of {active.length}
            </Text>
          </View>
          {viewerId === page.author.id && (
            <StageButton
              label="Delete your story"
              onPress={requestDelete}
              disabled={deleteState === "pending"}
            >
              Delete
            </StageButton>
          )}
          <StageButton label="Close stories" onPress={close}>
            Close
          </StageButton>
        </View>
      </View>
      <View
        style={styles.stage}
        onTouchStart={touchStart}
        onTouchEnd={() => hold(false)}
        onTouchCancel={() => hold(false)}
        onMoveShouldSetResponder={shouldSwipe}
        onResponderGrant={panGrant}
        onResponderRelease={panRelease}
        onResponderTerminate={panTerminate}
        onLayout={() => {
          if (!runtime.current.laidOut) {
            runtime.current.laidOut = true;
            setLaidOut(true);
            observe();
          }
        }}
      >
        {story.mediaType === "text" ? (
          <ScrollView contentContainerStyle={styles.textStage}>
            <Text style={styles.storyText}>{story.text}</Text>
          </ScrollView>
        ) : story.media ? (
          story.mediaType === "photo" ? (
            <Image
              key={`${story.id}:${retry}`}
              source={{ uri: story.media }}
              recyclingKey={`${viewerId}:${story.id}:${retry}`}
              cachePolicy="none"
              contentFit="contain"
              style={styles.media}
              accessibilityLabel={
                story.text
                  ? `Story photo: ${story.text}`
                  : `Story photo by ${page.author.name}`
              }
              onDisplay={() =>
                setMedia({
                  ready: true,
                  error: false,
                  durationMs: storyPlaybackDuration("photo"),
                })
              }
              onError={() =>
                setMedia({
                  ready: false,
                  error: true,
                  durationMs: storyPlaybackDuration("photo"),
                })
              }
              fallback={<ActivityIndicator color="#FFFFFF" />}
              unavailableLabel="This story photo could not load."
              unavailableContent={
                <Text style={styles.statusText}>
                  This story photo could not load.
                </Text>
              }
              onRetry={() =>
                setMedia({
                  ready: false,
                  error: false,
                  durationMs: storyPlaybackDuration("photo"),
                })
              }
            />
          ) : (
            <StoryVideoMedia
              key={`${viewerId}:${story.id}:${retry}`}
              uri={story.media}
              paused={playbackPaused}
              onReadiness={setMedia}
              onEnded={videoEnded}
              label={`Story video by ${page.author.name}`}
            />
          )
        ) : (
          <Text style={styles.statusText}>
            This story’s media is unavailable.
          </Text>
        )}
        <View pointerEvents="box-none" style={styles.tapZones}>
          {([-1, 1] as const).map((direction) => (
            <Pressable
              key={direction}
              accessible={false}
              importantForAccessibility="no"
              style={styles.tapZone}
              onPressIn={() => {
                longPress.current = false;
                hold(true);
              }}
              onLongPress={() => {
                longPress.current = true;
                hold(true);
              }}
              delayLongPress={200}
              onPressOut={() => hold(false)}
              onPress={() => {
                if (
                  !longPress.current &&
                  current() &&
                  !runtime.current.deleting
                )
                  onNavigate(direction);
              }}
            />
          ))}
        </View>
        {!readiness.ready && !readiness.error && story.media && (
          <View pointerEvents="none" style={styles.loadingMedia}>
            <ActivityIndicator
              color="#FFFFFF"
              accessibilityLabel="Loading story media"
            />
          </View>
        )}
      </View>
      <View style={styles.footer}>
        {story.mediaType !== "text" && !!story.text && (
          <ScrollView style={styles.captionScroll}>
            <Text style={styles.caption}>{story.text}</Text>
          </ScrollView>
        )}
        {!readiness.ready && !readiness.error && story.media && (
          <StageButton
            label="Retry loading story media"
            onPress={retryMedia}
            disabled={nextDisabled}
          />
        )}
        {(readiness.error || (story.mediaType !== "text" && !story.media)) && (
          <View style={styles.notice}>
            <Text accessibilityLiveRegion="polite" style={styles.statusText}>
              This story’s media could not load.
            </Text>
            {story.media && (
              <StageButton label="Retry story media" onPress={retryMedia} />
            )}
          </View>
        )}
        {watchState === "error" && (
          <View style={styles.notice}>
            <Text accessibilityLiveRegion="polite" style={styles.subtle}>
              Couldn’t save that you viewed this story.
            </Text>
            <StageButton
              label="Retry marking story viewed"
              onPress={() => void acknowledge()}
            >
              Retry mark viewed
            </StageButton>
          </View>
        )}
        {watchState === "pending" && (
          <Text style={styles.subtle}>Saving view…</Text>
        )}
        {deleteState === "error" && (
          <Text accessibilityLiveRegion="polite" style={styles.statusText}>
            The story wasn’t deleted. Try Delete again.
          </Text>
        )}
        {deleteState === "pending" && (
          <Text accessibilityLiveRegion="polite" style={styles.subtle}>
            Deleting story…
          </Text>
        )}
        {railError && (
          <View style={styles.notice}>
            <Text style={styles.subtle}>Couldn’t refresh other authors.</Text>
            <StageButton label="Retry other authors" onPress={onRetryRail} />
          </View>
        )}
        <View style={styles.controls}>
          <StageButton
            label="Previous story"
            onPress={() => onNavigate(-1)}
            disabled={!canPrevious || nextDisabled}
          >
            Previous
          </StageButton>
          <StageButton
            label={paused ? "Resume story" : "Pause story"}
            onPress={togglePause}
            disabled={nextDisabled}
          >
            {paused || held ? "Resume" : "Pause"}
          </StageButton>
          <StageButton
            label="Next story"
            onPress={() => onNavigate(1)}
            disabled={nextDisabled}
          >
            Next
          </StageButton>
        </View>
        <View style={styles.controls}>
          <StageButton
            label="Previous author"
            onPress={() => onNavigate(-1, true)}
            disabled={!canPreviousAuthor || nextDisabled}
          >
            Previous author
          </StageButton>
          <StageButton
            label="Next author"
            onPress={() => onNavigate(1, true)}
            disabled={!canNextAuthor || nextDisabled}
          >
            Next author
          </StageButton>
        </View>
      </View>
    </View>
  );
}

/** Only the currently displayed video's authorized source is mounted. The hook releases its player on unmount. */
export function StoryVideoMedia({
  uri,
  paused,
  onReadiness,
  label,
  onEnded,
}: {
  uri: string;
  paused: boolean;
  onReadiness: (state: MediaReadiness) => void;
  label: string;
  onEnded?: () => void;
}) {
  const source = useMediaSource(uri);
  if (!source)
    return (
      <View style={styles.media}>
        <ActivityIndicator
          color="#FFFFFF"
          accessibilityLabel="Preparing authorized video"
        />
      </View>
    );
  return (
    <AuthorizedStoryVideo
      source={source}
      paused={paused}
      onReadiness={onReadiness}
      label={label}
      onEnded={onEnded}
    />
  );
}
function AuthorizedStoryVideo({
  source,
  paused,
  onReadiness,
  label,
  onEnded,
}: {
  source: { uri: string; headers?: Record<string, string> };
  paused: boolean;
  onReadiness: (state: MediaReadiness) => void;
  label: string;
  onEnded?: () => void;
}) {
  const player = useVideoPlayer({ ...source, useCaching: false }, (video) => {
    video.loop = false;
    video.staysActiveInBackground = false;
    video.timeUpdateEventInterval = 0.1;
  });
  const { status } = useEvent(player, "statusChange", {
    status: player.status,
  });
  const { isPlaying } = useEvent(player, "playingChange", {
    isPlaying: player.playing,
  });
  const loadedSource = useEvent(player, "sourceLoad");
  const [firstFrame, setFirstFrame] = useState(false);
  const navigation = useNavigation();
  const durationMs = storyPlaybackDuration("video", loadedSource?.duration);
  useEventListener(player, "playToEnd", () => onEnded?.());
  useEffect(() => {
    onReadiness({
      ready: firstFrame && status === "readyToPlay" && (isPlaying || paused),
      error: status === "error",
      durationMs,
    });
  }, [durationMs, firstFrame, isPlaying, onReadiness, paused, status]);
  useEffect(() => {
    if (
      paused ||
      status !== "readyToPlay" ||
      !navigation.isFocused() ||
      AppState.currentState !== "active"
    )
      player.pause();
    else player.play();
  }, [navigation, paused, player, status]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") player.pause();
    });
    const blur = navigation.addListener("blur", () => player.pause());
    return () => {
      subscription.remove();
      blur();
    };
  }, [navigation, player]);
  return (
    <VideoView
      player={player}
      nativeControls={false}
      contentFit="contain"
      fullscreenOptions={{ enable: false }}
      allowsPictureInPicture={false}
      startsPictureInPictureAutomatically={false}
      playsInline
      onFirstFrameRender={() => setFirstFrame(true)}
      accessibilityLabel={label}
      style={styles.media}
    />
  );
}

const styles = StyleSheet.create({
  // This is a media stage, not an application-wide theme change.
  screen: { flex: 1, backgroundColor: C.ink },
  top: { paddingHorizontal: 12, paddingTop: 8, gap: 10 },
  segments: { flexDirection: "row", gap: 4 },
  segment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: "#FFFFFF45",
  },
  segmentFill: { height: "100%", backgroundColor: "#FFFFFF" },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  authorCopy: { flex: 1 },
  authorName: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  subtle: { color: "#E3E6E0", fontSize: 12, lineHeight: 18 },
  stage: { flex: 1, minHeight: 100, marginTop: 10, position: "relative" },
  media: {
    width: "100%",
    height: "100%",
    backgroundColor: C.ink,
    justifyContent: "center",
  },
  textStage: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 24,
  },
  storyText: {
    color: "#FFFFFF",
    fontSize: 24,
    lineHeight: 34,
    fontWeight: "600",
    textAlign: "center",
  },
  tapZones: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  tapZone: { width: "24%", height: "100%" },
  loadingMedia: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  footer: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, gap: 6 },
  captionScroll: { maxHeight: 100 },
  caption: { color: "#FFFFFF", fontSize: 15, lineHeight: 22, paddingBottom: 4 },
  controls: { flexDirection: "row", justifyContent: "space-between", gap: 6 },
  button: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 12,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 8,
    backgroundColor: "#FFFFFF18",
  },
  buttonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  disabled: { opacity: 0.45 },
  notice: { gap: 5, alignItems: "center" },
  statusText: {
    color: "#FFFFFF",
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
  },
  stateClose: { alignItems: "flex-end", padding: 12 },
  stateContent: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
});
