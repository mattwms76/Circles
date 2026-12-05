import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  type GestureResponderEvent,
} from "react-native";
import { useNavigation } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "@/components/media-image";
import { UserAvatar } from "@/components/user-avatar";
import {
  createStoryDisplayLedger,
  storyMonotonicNow,
  storyPlaybackDuration,
  observeStoryDisplay,
  storyServerNow,
  storySwipeDirection,
  type StoryClock,
} from "../lib/stories-viewer";
import { type StoriesAuthorPage, type StoryItem } from "../shared/stories";
import { styles } from "./stories-viewer-styles";
import { StoryVideoMedia, type MediaReadiness } from "./stories-viewer-video";
import { StageButton } from "./stories-viewer-controls";
import { ReportReasons } from "./report-controls";
import type { ReportReason } from "../shared/safety-reasons";
import { t } from "../lib/i18n";

/**
 * One story's playback stage: media readiness, watch acknowledgement, long-press hold and the
 * delete affordance. Extracted from the viewer so a change to playback cannot disturb the rail,
 * author navigation or admission logic around it.
 */
export function StoryPlayback({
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
  onReport,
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
  onReport: (storyId: number, reason: ReportReason) => Promise<void>;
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
  const [reportState, setReportState] = useState<
    "idle" | "choose" | "pending" | "sent" | "error"
  >("idle");
  const reporting = useRef(false);
  const reportFlight = useRef(false);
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
        !state.deleting &&
        !reporting.current;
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
        !state.deleting &&
        !reporting.current;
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
      if (window.confirm(t("stories.deleteThisStoryItWillNo"))) void confirm();
      else cancel();
    } else
      Alert.alert(
        t("stories.deleteStory"),
        t("stories.itWillNoLongerBeVisible"),
        [
          { text: t("common.cancel"), style: "cancel", onPress: cancel },
          {
            text: t("common.delete"),
            style: "destructive",
            onPress: () => void confirm(),
          },
        ],
        { cancelable: true, onDismiss: cancel },
      );
  };
  const openReport = () => {
    if (!current() || viewerId === page.author.id || reportFlight.current)
      return;
    observe();
    reporting.current = true;
    setReportState("choose");
    observe();
  };
  const cancelReport = () => {
    if (!current() || reportFlight.current) return;
    reporting.current = false;
    setReportState("idle");
    observe();
  };
  const submitReport = async (reason: ReportReason) => {
    if (!current() || !reporting.current || reportFlight.current) return;
    reportFlight.current = true;
    setReportState("pending");
    try {
      await onReport(story.id, reason);
      if (!current()) return;
      reporting.current = false;
      setReportState("sent");
      observe();
    } catch {
      if (current()) setReportState("error");
    } finally {
      reportFlight.current = false;
    }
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
      if (
        direction &&
        current() &&
        !runtime.current.deleting &&
        !reporting.current
      )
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
    !laidOut ||
    reportState === "choose" ||
    reportState === "pending" ||
    reportState === "error";
  const nextDisabled =
    deleteState === "pending" ||
    reportState === "choose" ||
    reportState === "pending" ||
    reportState === "error";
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
          accessibilityLabel={t("stories.storyOf", {
            value: index + 1,
            length: active.length,
          })}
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
              {t("stories.of", { value: index + 1, length: active.length })}
            </Text>
          </View>
          {viewerId === page.author.id && (
            <StageButton
              label={t("stories.deleteYourStory")}
              onPress={requestDelete}
              disabled={deleteState === "pending"}
            >
              {t("common.delete")}
            </StageButton>
          )}
          {viewerId !== page.author.id && (
            <StageButton
              label={t("safety.reportThis", { noun: "story" })}
              onPress={openReport}
              disabled={reportState === "pending" || reportState === "sent"}
            >
              {reportState === "sent"
                ? t("safety.reported")
                : t("safety.report")}
            </StageButton>
          )}
          <StageButton label={t("stories.closeStories")} onPress={close}>
            {t("common.close")}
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
                  ? t("stories.storyPhoto", { text: story.text })
                  : t("stories.storyPhotoBy", { name: page.author.name })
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
              unavailableLabel={t("stories.thisStoryPhotoCouldNotLoad")}
              unavailableContent={
                <Text style={styles.statusText}>
                  {t("stories.thisStoryPhotoCouldNotLoad")}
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
              label={t("stories.storyVideoBy", { name: page.author.name })}
            />
          )
        ) : (
          <Text style={styles.statusText}>
            {t("stories.thisStorysMediaIsUnavailable")}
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
              accessibilityLabel={t("stories.loadingStoryMedia")}
            />
          </View>
        )}
      </View>
      <View style={styles.footer}>
        {(reportState === "choose" ||
          reportState === "pending" ||
          reportState === "error") && (
          <ScrollView
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
            style={{
              maxHeight: 320,
              backgroundColor: "#FFFFFF",
              borderRadius: 16,
            }}
            contentContainerStyle={{ padding: 16 }}
          >
            {reportState === "error" && (
              <Text accessibilityLiveRegion="polite">
                {t("safety.weCouldntSendYourReportTry")}
              </Text>
            )}
            <ReportReasons
              targetLabel={t("safety.thisStory")}
              pending={reportState === "pending"}
              onPick={(reason) => void submitReport(reason)}
              onCancel={cancelReport}
            />
          </ScrollView>
        )}
        {story.mediaType !== "text" && !!story.text && (
          <ScrollView style={styles.captionScroll}>
            <Text style={styles.caption}>{story.text}</Text>
          </ScrollView>
        )}
        {!readiness.ready && !readiness.error && story.media && (
          <StageButton
            label={t("stories.retryLoadingStoryMedia")}
            onPress={retryMedia}
            disabled={nextDisabled}
          />
        )}
        {(readiness.error || (story.mediaType !== "text" && !story.media)) && (
          <View style={styles.notice}>
            <Text accessibilityLiveRegion="polite" style={styles.statusText}>
              {t("stories.thisStorysMediaCouldNotLoad")}
            </Text>
            {story.media && (
              <StageButton
                label={t("stories.retryStoryMedia")}
                onPress={retryMedia}
              />
            )}
          </View>
        )}
        {watchState === "error" && (
          <View style={styles.notice}>
            <Text accessibilityLiveRegion="polite" style={styles.subtle}>
              {t("stories.couldntSaveThatYouViewedThis")}
            </Text>
            <StageButton
              label={t("stories.retryMarkingStoryViewed")}
              onPress={() => void acknowledge()}
            >
              {t("stories.retryMarkViewed")}
            </StageButton>
          </View>
        )}
        {watchState === "pending" && (
          <Text style={styles.subtle}>{t("stories.savingView")}</Text>
        )}
        {deleteState === "error" && (
          <Text accessibilityLiveRegion="polite" style={styles.statusText}>
            {t("stories.theStoryWasntDeletedTryDelete")}
          </Text>
        )}
        {deleteState === "pending" && (
          <Text accessibilityLiveRegion="polite" style={styles.subtle}>
            {t("stories.deletingStory")}
          </Text>
        )}
        {railError && (
          <View style={styles.notice}>
            <Text style={styles.subtle}>
              {t("stories.couldntRefreshOtherAuthors")}
            </Text>
            <StageButton
              label={t("stories.retryOtherAuthors")}
              onPress={onRetryRail}
            />
          </View>
        )}
        <View style={styles.controls}>
          <StageButton
            label={t("stories.previousStory")}
            onPress={() => onNavigate(-1)}
            disabled={!canPrevious || nextDisabled}
          >
            {t("stories.previous")}
          </StageButton>
          <StageButton
            label={paused ? t("stories.resumeStory") : t("stories.pauseStory")}
            onPress={togglePause}
            disabled={nextDisabled}
          >
            {paused || held ? t("stories.resume") : t("stories.pause")}
          </StageButton>
          <StageButton
            label={t("stories.nextStory")}
            onPress={() => onNavigate(1)}
            disabled={nextDisabled}
          >
            {t("stories.next")}
          </StageButton>
        </View>
        <View style={styles.controls}>
          <StageButton
            label={t("stories.previousAuthor")}
            onPress={() => onNavigate(-1, true)}
            disabled={!canPreviousAuthor || nextDisabled}
          >
            {t("stories.previousAuthor")}
          </StageButton>
          <StageButton
            label={t("stories.nextAuthor")}
            onPress={() => onNavigate(1, true)}
            disabled={!canNextAuthor || nextDisabled}
          >
            {t("stories.nextAuthor")}
          </StageButton>
        </View>
      </View>
    </View>
  );
}
