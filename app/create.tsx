import { SPACE, TYPE } from "../lib/ui-scales";
import { ScreenMetadata } from "@/components/screen-metadata";
import { controlAccessibilityProps } from "../lib/control-accessibility";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  View,
  Pressable,
  Platform,
} from "react-native";
import Constants from "expo-constants";
import { Image } from "@/components/media-image";
import * as ImagePicker from "expo-image-picker";
import * as Crypto from "expo-crypto";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import { StatusMessage } from "@/components/status-message";
import { assetBase64, supportedMime } from "@/lib/media";
import { validateA26PickedComposerMedia } from "../lib/a26-circle-ui";
import {
  batch1OperationIdentityMatches,
  batch1OperationKey,
  createBatch1OperationGuard,
  createBatch1OperationInstance,
  type Batch1OperationScope,
} from "@/lib/batch1-mutation-feedback";
import {
  isCircleCoverMime,
  mediaUploadKey,
  normalizeCreateMode,
  parsePositiveSafeId,
  reusableUploadUrl,
  validateComposerDraft,
  type CreateMode,
  type ReusableUpload,
} from "@/lib/feed-ui-helpers";
import {
  d28014PrivacyPillControlStyle,
  d28014PrivacyPillLabelStyle,
} from "../lib/d28-014-privacy-pill";
import {
  canPublishToCreateRecipient,
  canRetryCreateRecipient,
  createRootSafeAreaInsets,
  resolveCreateRecipient,
} from "@/lib/design31-create";
import { resolveD28008AuthPresentation } from "../lib/d28-008-auth-presentation";
import {
  Heading,
  Button,
  C,
  Empty,
  Icon,
  IconButton,
  Input,
  Loading,
  photo,
  s,
  T,
  Wordmark,
  type IconName,
} from "@/components/circles-ui";
import { UserAvatar } from "@/components/user-avatar";
import { INTRODUCTION_DRAFT } from "@/shared/onboarding";
import { canPrefillIntroduction } from "@/lib/onboarding-introduction";
import {
  invalidateCircleDirectories,
  invalidatePostFeeds,
} from "@/lib/source-query-invalidation";
import {
  platformCreationIssue,
  platformUploadLimitMb,
} from "@/lib/platform-feature-ui";
import { useForegroundState } from "@/hooks/use-foreground-state";
import { VideoRecorder } from "@/components/video-recorder";
import { RecordedVideoPreview } from "@/components/recorded-video-preview";
import type { RecordedVideoDraft } from "@/shared/recorded-video";
import {
  deleteRecordedVideo,
  recordedVideoBase64,
} from "@/lib/recorded-video-files";
import {
  createPostPublishAttemptTracker,
  shouldKeepPostPublishAttemptUnsettled,
} from "@/lib/post-publish-attempt";
import { postPublishErrorMessage } from "@/lib/post-publish-error";
import {
  createStoryPublishAttemptTracker,
  isStoryCreateResultForViewer,
  shouldKeepStoryPublishAttemptUnsettled,
  storyPublicationIssue,
  unsettledStoryPublishAttemptForViewer,
} from "../lib/story-publish-attempt";
import {
  createStoryPublishLifecycle,
  reduceStoryPublishLifecycle,
  storyPublishLifecycleIsBusy,
  storyPublishPreparationIsFenced,
} from "../lib/story-publish-lifecycle";
import {
  STORIES_UNAVAILABLE_MESSAGE,
  STORY_TEXT_MAX_CODE_POINTS,
  storyTextCodePoints,
} from "../shared/stories";

type ComposerPublishSnapshot = {
  mode: CreateMode;
  text: string;
  name: string;
  category: string;
  privacy: "public" | "private";
  circleId: number | undefined;
  asset: ImagePicker.ImagePickerAsset | null;
  recordedDraft: RecordedVideoDraft | null;
  reusableUpload: ReusableUpload | null;
  liveThumbnail: string;
};

type ComposerPublishError = {
  scope: Batch1OperationScope;
  message: string;
};

function composerResourceId(mode: CreateMode, circleId: number | undefined) {
  return `composer:${mode}:${circleId ?? "everyone"}`;
}

function ComposerPill({
  title,
  selected = false,
  onPress,
  icon,
  disabled = false,
  privacyPill = false,
}: {
  title: string;
  selected?: boolean;
  onPress: () => void;
  icon?: IconName;
  disabled?: boolean;
  privacyPill?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      {...controlAccessibilityProps({ selected, disabled })}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          paddingHorizontal: SPACE[16],
          paddingVertical: SPACE[10],
          minHeight: 44,
          borderRadius: 24,
          backgroundColor: selected ? C.ink : C.paper,
          borderWidth: 1,
          borderColor: selected ? C.ink : C.controlBorder,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: SPACE[6],
          opacity: disabled ? 0.55 : pressed ? 0.7 : 1,
        },
        privacyPill && d28014PrivacyPillControlStyle,
      ]}
    >
      {icon && (
        <Icon name={icon} size={15} color={selected ? C.onInk : C.secondary} />
      )}
      <T
        style={[
          {
            ...TYPE.meta,
            fontWeight: "600",
            color: selected ? C.onInk : C.secondary,
          },
          privacyPill && d28014PrivacyPillLabelStyle,
        ]}
      >
        {title}
      </T>
    </Pressable>
  );
}

export default function CreateScreen() {
  const { user } = useCircles();
  const params = useLocalSearchParams();
  const routeKey = JSON.stringify([params.mode, params.circleId, params.intro]);
  return (
    <CreateScreenForAccount key={`${user?.id ?? "anonymous"}:${routeKey}`} />
  );
}

function CreateScreenForAccount() {
  const params = useLocalSearchParams<{
    mode?: string | string[];
    circleId?: string | string[];
    intro?: string | string[];
  }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, authState, refresh, requireAuth, notify, showLogin } =
    useCircles();
  const authPresentation = resolveD28008AuthPresentation(authState, !!user);
  const authenticated = authPresentation === "authenticated" && !!user;
  const [mode, setMode] = useState<CreateMode>(() =>
    normalizeCreateMode(params.mode),
  );
  const [draftText, setDraftText] = useState("");
  const [textEdited, setTextEdited] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Lifestyle");
  const [privacy, setPrivacy] = useState<"public" | "private">("public");
  const [circleId, setCircleId] = useState<number | undefined>(() =>
    parsePositiveSafeId(params.circleId),
  );
  const introductionRequested =
    params.intro === "1" && mode === "post" && !!circleId;
  const introductionTarget = trpc.onboarding.introductionTarget.useQuery(
    { circleId: circleId ?? 1 },
    {
      enabled: introductionRequested && authenticated,
      staleTime: 0,
      refetchOnMount: "always",
      retry: false,
    },
  );
  const verifiedIntroduction = canPrefillIntroduction({
    requested: introductionRequested,
    accountId: authenticated ? user?.id : null,
    circleId,
    target: introductionTarget.data,
    confirmed:
      introductionTarget.isFetchedAfterMount &&
      !introductionTarget.isFetching &&
      !introductionTarget.isError,
  });
  const text =
    !textEdited && verifiedIntroduction ? INTRODUCTION_DRAFT : draftText;
  function setText(value: string) {
    if (!canEditDraft()) return;
    setTextEdited(true);
    setDraftText(value);
  }
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [reusableUpload, setReusableUpload] = useState<ReusableUpload | null>(
    null,
  );
  const [recordedDraft, setRecordedDraft] = useState<RecordedVideoDraft | null>(
    null,
  );
  const recordedDraftRef = useRef<RecordedVideoDraft | null>(null);
  const [recorderScope, setRecorderScope] =
    useState<Batch1OperationScope | null>(null);
  const recorderScopeRef = useRef<Batch1OperationScope | null>(null);
  const focusedRef = useRef(false);
  const foreground = useForegroundState();
  const foregroundRef = useRef(foreground);
  const [postAttempt] = useState(() => createPostPublishAttemptTracker());
  const [storyAttempt] = useState(() => createStoryPublishAttemptTracker());
  const [publishUncertain, setPublishUncertain] = useState(false);
  const [publishLifecycle, setPublishLifecycle] = useState(
    createStoryPublishLifecycle,
  );
  const publishStage = publishLifecycle.stage;
  const mountedRef = useRef(false);
  const scopeRef = useRef<Batch1OperationScope | null>(null);
  const [operationInstance] = useState(() => createBatch1OperationInstance());
  const [publishGuard] = useState(() => createBatch1OperationGuard());
  const [composerRevision, setComposerRevision] = useState(0);
  const [publishError, setPublishError] = useState<ComposerPublishError | null>(
    null,
  );
  const accountId = user?.id ?? null;
  const currentComposerResourceId = composerResourceId(mode, circleId);
  const composerIdentity = useMemo(
    () =>
      operationInstance.createIdentity(
        accountId,
        currentComposerResourceId,
        composerRevision,
      ),
    [accountId, composerRevision, currentComposerResourceId, operationInstance],
  );
  const isPublishing = storyPublishLifecycleIsBusy(
    publishLifecycle,
    composerIdentity,
  );
  const canReconcileStory =
    mode === "story" &&
    unsettledStoryPublishAttemptForViewer(storyAttempt, accountId) !== null;
  const visiblePublishError =
    publishError &&
    batch1OperationIdentityMatches(publishError.scope, composerIdentity)
      ? publishError.message
      : null;
  const isDraftLocked = isPublishing || publishUncertain;

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      mountedRef.current = true;
      const scope = operationInstance.activate(composerIdentity);
      scopeRef.current = scope;
      return () => {
        focusedRef.current = false;
        mountedRef.current = false;
        operationInstance.deactivate(scope);
        if (scopeRef.current?.instanceId === scope?.instanceId) {
          scopeRef.current = null;
        }
        if (scope) {
          // Clear focus-only feedback, not the immutable submitted attempt or
          // a still-running preparation fence. A later focus can reconcile it.
          setPublishLifecycle((current) =>
            reduceStoryPublishLifecycle(current, { type: "blur", scope }),
          );
          setPublishError((current) =>
            current &&
            batch1OperationKey(current.scope) === batch1OperationKey(scope)
              ? null
              : current,
          );
        }
        const owned = recordedDraftRef.current;
        recordedDraftRef.current = null;
        if (owned)
          void deleteRecordedVideo(owned.localUri).catch(() => undefined);
        setRecordedDraft(null);
        setAsset((current) => (owned ? null : current));
        recorderScopeRef.current = null;
        setRecorderScope(null);
      };
    }, [composerIdentity, operationInstance]),
  );

  useEffect(() => {
    foregroundRef.current = foreground;
  }, [foreground]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") return;
      foregroundRef.current = false;
      recorderScopeRef.current = null;
      setRecorderScope(null);
    });
    return () => subscription.remove();
  }, []);

  const circles = trpc.social.circles.useQuery(
    {},
    {
      enabled: authenticated,
      staleTime: 0,
      refetchOnMount: "always",
      retry: false,
    },
  );
  const visibleCircles =
    mode === "story" &&
    (!circles.isFetchedAfterMount || circles.isFetching || circles.isError)
      ? undefined
      : circles.data;
  const recipient = resolveCreateRecipient({
    circleId,
    circles: visibleCircles,
    isResolving:
      circles.isPending ||
      circles.isFetching ||
      (mode === "story" && !circles.isFetchedAfterMount && !circles.isError),
    isError: circles.isError,
  });
  const recipientAllowsPublish =
    mode === "circle" || canPublishToCreateRecipient(recipient);
  const recipientCanRetry = canRetryCreateRecipient(recipient);
  const profile = trpc.social.profile.useQuery(
    { id: user?.id },
    { enabled: authenticated },
  );
  const currentProfile =
    !profile.isError && profile.data?.id === user?.id
      ? profile.data
      : undefined;
  const utils = trpc.useUtils();
  const upload = trpc.social.upload.useMutation();
  const post = trpc.social.createPost.useMutation();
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
  const storyIssue =
    mode === "story" && authenticated
      ? storyPublicationIssue({
          status: storiesStatus.data,
          confirmed: storiesStatus.isFetchedAfterMount,
          isFetching: storiesStatus.isFetching,
          isError: storiesStatus.isError,
        })
      : null;
  const publicationIssue =
    mode === "post" && authenticated
      ? !publicationStatus.isFetchedAfterMount || publicationStatus.isFetching
        ? "Checking retry-safe publishing…"
        : publicationStatus.isError || publicationStatus.data?.ready !== true
          ? "Retry-safe publishing is not enabled yet. You can record and preview locally; Publish is unavailable until the reviewed database update is installed."
          : null
      : null;
  const visiblePlatformStatus = platformStatus.isError
    ? undefined
    : platformStatus.data;
  const creationIssue = platformCreationIssue(
    visiblePlatformStatus,
    mode,
    !!asset,
  );
  const maxUploadMb = platformUploadLimitMb(visiblePlatformStatus);

  function publishScopeIsCurrent(scope: Batch1OperationScope): boolean {
    return (
      mountedRef.current &&
      focusedRef.current &&
      operationInstance.isCurrent(scope)
    );
  }

  function draftEditingLocked(): boolean {
    const scope = scopeRef.current;
    return (
      postAttempt.isUnsettled() ||
      storyAttempt.isUnsettled() ||
      (mode === "story" && publishGuard.isActiveForAccount(accountId)) ||
      (!!scope && publishGuard.isActive(scope))
    );
  }

  function canEditDraft(): boolean {
    const scope = scopeRef.current;
    return (
      foregroundRef.current &&
      !!scope &&
      publishScopeIsCurrent(scope) &&
      !draftEditingLocked()
    );
  }

  function recorderScopeMatches(scope: Batch1OperationScope): boolean {
    const current = recorderScopeRef.current;
    return (
      !!current &&
      batch1OperationKey(current) === batch1OperationKey(scope) &&
      publishScopeIsCurrent(scope)
    );
  }

  function closeRecorder(scope?: Batch1OperationScope) {
    const current = recorderScopeRef.current;
    if (
      !current ||
      (scope && batch1OperationKey(current) !== batch1OperationKey(scope))
    ) {
      return;
    }
    recorderScopeRef.current = null;
    setRecorderScope((active) =>
      active && batch1OperationKey(active) === batch1OperationKey(current)
        ? null
        : active,
    );
  }

  function changeName(value: string) {
    if (!canEditDraft()) return;
    setName(value);
  }

  function changeCategory(value: string) {
    if (!canEditDraft()) return;
    setCategory(value);
  }

  function changePrivacy(value: "public" | "private") {
    if (!canEditDraft()) return;
    setPrivacy(value);
  }

  function changeCircleId(value: number | undefined) {
    if (!canEditDraft()) return;
    if (value !== circleId) {
      clearSelectedMedia();
      closeRecorder();
      setComposerRevision((current) => current + 1);
    }
    setCircleId(value);
  }

  function clearSelectedMedia() {
    if (postAttempt.isUnsettled() || storyAttempt.isUnsettled()) return;
    const owned = recordedDraftRef.current;
    recordedDraftRef.current = null;
    if (owned) void deleteRecordedVideo(owned.localUri).catch(() => undefined);
    setRecordedDraft(null);
    setAsset(null);
    setReusableUpload(null);
    postAttempt.clear();
    storyAttempt.clear();
  }

  function recordVideo() {
    if (
      !canEditDraft() ||
      (mode !== "post" && mode !== "story") ||
      authState !== "authenticated" ||
      recorderScopeRef.current !== null
    )
      return;
    const scope = scopeRef.current;
    if (!scope || !foregroundRef.current || !publishScopeIsCurrent(scope))
      return;
    const issue = platformCreationIssue(visiblePlatformStatus, mode, true);
    if (issue) {
      notify(issue, "error");
      return;
    }
    recorderScopeRef.current = scope;
    setRecorderScope(scope);
  }

  function retakeRecordedVideo() {
    if (!canEditDraft()) return;
    clearSelectedMedia();
    recordVideo();
  }

  function acceptRecording(
    draft: RecordedVideoDraft,
    scope: Batch1OperationScope,
  ) {
    if (!recorderScopeMatches(scope) || !canEditDraft()) {
      void deleteRecordedVideo(draft.localUri).catch(() => undefined);
      return;
    }
    clearSelectedMedia();
    recordedDraftRef.current = draft;
    setRecordedDraft(draft);
    setAsset({
      uri: draft.localUri,
      type: "video",
      mimeType: draft.mimeType,
      fileSize: draft.fileSize,
      duration: draft.durationMs,
      width: draft.width,
      height: draft.height,
    });
    closeRecorder(scope);
  }

  function selectMode(nextMode: CreateMode) {
    if (!canEditDraft()) return;
    const issue = platformCreationIssue(
      visiblePlatformStatus,
      nextMode,
      !!asset,
    );
    if (issue) {
      notify(issue, "error");
      return;
    }
    if (nextMode === "circle" && asset) {
      try {
        if (!isCircleCoverMime(supportedMime(asset))) {
          clearSelectedMedia();
          notify(
            "Circle covers need a JPEG, PNG, or WebP photo. The video was removed.",
            "error",
          );
        }
      } catch {
        clearSelectedMedia();
        notify("Choose a supported cover photo for your circle.", "error");
      }
    }
    if (nextMode !== mode) {
      if (recordedDraftRef.current) clearSelectedMedia();
      closeRecorder();
      setComposerRevision((current) => current + 1);
    }
    setMode(nextMode);
  }

  async function pickMedia() {
    if (!canEditDraft()) return;
    const issue = platformCreationIssue(visiblePlatformStatus, mode, true);
    if (issue) {
      notify(issue, "error");
      return;
    }
    const scope = scopeRef.current;
    if (!scope) return;
    const pickerSnapshot = {
      scope,
      mode,
      maxUploadMb,
    };
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes:
          pickerSnapshot.mode === "circle" ? ["images"] : ["images", "videos"],
        quality: 0.8,
        base64: true,
      });
    } catch {
      if (!publishScopeIsCurrent(pickerSnapshot.scope)) return;
      notify(
        "Photo library could not open. Check your device permissions.",
        "error",
      );
      return;
    }

    if (
      !foregroundRef.current ||
      !publishScopeIsCurrent(pickerSnapshot.scope) ||
      !canEditDraft()
    )
      return;
    if (!result.canceled) {
      const nextAsset = result.assets[0];
      const validation = validateA26PickedComposerMedia({
        asset: nextAsset,
        mode: pickerSnapshot.mode,
        maxUploadMb: pickerSnapshot.maxUploadMb,
      });
      if (validation.kind === "invalid") {
        notify(validation.message, "error");
        return;
      }
      clearSelectedMedia();
      setAsset(nextAsset);
      // A changed selection cannot safely reuse the prior upload URL.
      setReusableUpload(null);
    }
  }
  async function uploadAsset(
    snapshot: ComposerPublishSnapshot,
    scope: Batch1OperationScope,
  ): Promise<string | undefined | null> {
    if (!snapshot.asset) return undefined;
    const mimeType = supportedMime(snapshot.asset);
    const recorded = snapshot.recordedDraft;
    if (
      recorded &&
      (snapshot.asset.type !== "video" ||
        snapshot.asset.uri !== recorded.localUri ||
        mimeType !== recorded.mimeType ||
        snapshot.asset.fileSize !== recorded.fileSize)
    ) {
      throw new Error(
        "This recording is no longer available. Record it again and try again.",
      );
    }
    if (snapshot.mode === "circle" && !isCircleCoverMime(mimeType)) {
      throw new Error("Circle covers need a JPEG, PNG, or WebP photo.");
    }
    const key = mediaUploadKey({
      uri: snapshot.asset.uri,
      mimeType,
      fileSize: snapshot.asset.fileSize,
    });
    const previousUrl = reusableUploadUrl(snapshot.reusableUpload, key);
    if (previousUrl) return previousUrl;

    const base64 = recorded
      ? await recordedVideoBase64(recorded, maxUploadMb * 1024 * 1024)
      : await assetBase64(snapshot.asset);
    if (!publishScopeIsCurrent(scope)) return null;
    const result = await upload.mutateAsync({
      base64,
      mimeType,
      ...(recorded
        ? {
            recording: {
              maxDurationSeconds: recorded.maxDurationSeconds,
            },
          }
        : {}),
    });
    if (!publishScopeIsCurrent(scope)) return null;
    // Keep the canonical URL only for this exact selected asset. A failed
    // subsequent publish can retry without duplicating media; the client never
    // deletes an upload because it cannot prove that it is still unreferenced.
    setReusableUpload({ key, url: result.url });
    return result.url;
  }

  async function publishAfterAuth(
    scope: Batch1OperationScope,
    snapshot: ComposerPublishSnapshot,
  ) {
    let postRequestStarted = false;
    let storyRequestStarted = false;
    const pendingStory =
      snapshot.mode === "story"
        ? unsettledStoryPublishAttemptForViewer(storyAttempt, scope.accountId)
        : null;
    const validationError = validateComposerDraft({
      mode: snapshot.mode,
      text: pendingStory?.text ?? snapshot.text,
      name: snapshot.name,
      category: snapshot.category,
      hasMedia: !!snapshot.asset || !!pendingStory?.media,
    });
    if (validationError) {
      if (publishScopeIsCurrent(scope)) {
        setPublishError({ scope, message: validationError });
        notify(validationError, "error");
      }
      return;
    }
    if (
      snapshot.mode === "live" &&
      Platform.OS !== "web" &&
      Constants.executionEnvironment === "storeClient"
    ) {
      const message =
        "Live broadcasting needs a Circles development or release build. Expo Go can preview the social screens.";
      if (publishScopeIsCurrent(scope)) {
        setPublishError({ scope, message });
        notify(message, "error");
      }
      return;
    }
    try {
      if (snapshot.mode === "story" && scope.accountId === null)
        throw new Error("Sign in to share your story.");
      // Only a new publication needs readiness/upload/audience admission.
      // A submitted retry sends the original matched payload to reconcile a
      // receipt even after availability changes or circle membership is lost.
      if (!pendingStory) {
        const currentStatus = await platformStatus.refetch();
        if (!publishScopeIsCurrent(scope)) return;
        const issue = platformCreationIssue(
          currentStatus.isError ? undefined : currentStatus.data,
          snapshot.mode,
          !!snapshot.asset,
        );
        if (issue) throw new Error(issue);
      }
      if (snapshot.mode === "story" && !pendingStory) {
        const status = await storiesStatus.refetch();
        if (!publishScopeIsCurrent(scope)) return;
        if (status.isError || status.data?.ready !== true)
          throw new Error(STORIES_UNAVAILABLE_MESSAGE);
        if (snapshot.circleId !== undefined) {
          const audience = await circles.refetch();
          if (!publishScopeIsCurrent(scope)) return;
          if (
            audience.isError ||
            !audience.data?.some(
              (item) => item.id === snapshot.circleId && item.joined,
            )
          )
            throw new Error(
              "The selected circle is unavailable. Your draft and audience have been kept.",
            );
        }
      }
      if (snapshot.mode === "post") {
        const status = await publicationStatus.refetch();
        if (!publishScopeIsCurrent(scope)) return;
        if (status.isError || status.data?.ready !== true) {
          throw new Error(
            "Retry-safe publishing is temporarily unavailable. Your local draft has been kept.",
          );
        }
      }
      if (!pendingStory)
        setPublishLifecycle((current) =>
          reduceStoryPublishLifecycle(current, {
            type: "stage",
            scope,
            stage: "uploading",
          }),
        );
      // An ambiguous story already owns its immutable managed media URL. Retry
      // cannot upload again, even if the upload query/cache later changes.
      const media = pendingStory
        ? pendingStory.media
        : await uploadAsset(snapshot, scope);
      if (media === null || !publishScopeIsCurrent(scope)) return;
      if (snapshot.mode === "story") {
        if (scope.accountId === null) return;
        const attempt =
          pendingStory ??
          storyAttempt.prepare(
            {
              viewerScope: scope.accountId,
              text: snapshot.text,
              media,
              mediaType: snapshot.asset
                ? snapshot.asset.type === "video"
                  ? "video"
                  : "photo"
                : "text",
              circleId: snapshot.circleId,
            },
            () => Crypto.randomUUID(),
          );
        storyAttempt.markSubmitted();
        setPublishUncertain(true);
        setPublishLifecycle((current) =>
          reduceStoryPublishLifecycle(current, { type: "submitted", scope }),
        );
        storyRequestStarted = true;
        const result = await story.mutateAsync(attempt);
        if (!publishScopeIsCurrent(scope)) return;
        if (!isStoryCreateResultForViewer(result, scope.accountId))
          throw new Error(
            "Story publication could not be confirmed for this account.",
          );
        storyAttempt.clear();
        setPublishUncertain(false);
        clearSelectedMedia();
        void utils.stories.rail.invalidate({ viewerScope: scope.accountId });
        notify(
          "Your story is shared. It disappears after 24 hours.",
          "success",
        );
        router.replace(`/stories/${result.viewerId}?storyId=${result.storyId}`);
      } else if (snapshot.mode === "post") {
        const attempt = postAttempt.prepare(
          {
            text: snapshot.text.trim(),
            media,
            mediaType: snapshot.asset
              ? snapshot.asset.type === "video"
                ? "video"
                : "photo"
              : "text",
            circleId: snapshot.circleId,
          },
          () => Crypto.randomUUID(),
        );
        postAttempt.markSubmitted();
        setPublishUncertain(true);
        setPublishLifecycle((current) =>
          reduceStoryPublishLifecycle(current, {
            type: "stage",
            scope,
            stage: "publishing",
          }),
        );
        postRequestStarted = true;
        await post.mutateAsync(attempt);
        if (!publishScopeIsCurrent(scope)) return;
        postAttempt.clear();
        setPublishUncertain(false);
        clearSelectedMedia();
        void invalidatePostFeeds(utils);
        notify("Your moment is out in the world.", "success");
        router.back();
      } else if (snapshot.mode === "circle") {
        const result = await circle.mutateAsync({
          name: snapshot.name.trim(),
          description: snapshot.text.trim(),
          category: snapshot.category,
          privacy: snapshot.privacy,
          image:
            media ||
            (snapshot.category === "Outdoors" ? photo.mountains : photo.coffee),
          color: C.sage,
        });
        if (!publishScopeIsCurrent(scope)) return;
        void invalidateCircleDirectories(utils);
        notify("A new circle. A new beginning.", "success");
        router.replace(`/circle/${result.id}`);
      } else {
        const result = await live.mutateAsync({
          title: snapshot.name.trim(),
          circleId: snapshot.circleId,
          thumbnail: media || snapshot.liveThumbnail,
        });
        if (!publishScopeIsCurrent(scope)) return;
        router.replace(`/live/${result.id}?host=1`);
      }
    } catch (error) {
      if (!publishScopeIsCurrent(scope)) return;
      const postUncertain = shouldKeepPostPublishAttemptUnsettled({
        isPost: snapshot.mode === "post",
        hasUnsettledAttempt: postAttempt.isUnsettled(),
        postRequestStarted,
        error,
      });
      const storyUncertain = shouldKeepStoryPublishAttemptUnsettled({
        isStory: snapshot.mode === "story",
        hasUnsettledAttempt: storyAttempt.isUnsettled(),
        storyRequestStarted,
        error,
      });
      const uncertain = postUncertain || storyUncertain;
      if (!postUncertain && postRequestStarted) postAttempt.reject();
      if (!storyUncertain && storyRequestStarted) storyAttempt.reject();
      setPublishUncertain(uncertain);
      const message = uncertain
        ? snapshot.mode === "story"
          ? "Story publication hasn’t been confirmed. Your draft is locked; Retry checks the same story without another upload or publication."
          : "Publication hasn't been confirmed. Your draft is locked so Retry checks the same publication without creating another post."
        : postPublishErrorMessage(error);
      setPublishError({ scope, message });
      notify(message, "error");
    }
  }

  function publish() {
    if (
      !foregroundRef.current ||
      (!recipientAllowsPublish && !canReconcileStory)
    )
      return;

    const startPublish = () => {
      const scope = scopeRef.current;
      if (!scope || !publishScopeIsCurrent(scope)) return;
      // The per-activation guard alone does not fence a new focus while an old
      // upload is pending. Only submitted immutable Story retries may overlap.
      if (
        storyPublishPreparationIsFenced({
          isStory: mode === "story",
          hasUnsettledAttempt: storyAttempt.isUnsettled(),
          hasActiveOperation: publishGuard.isActiveForAccount(scope.accountId),
        })
      )
        return;
      const snapshot: ComposerPublishSnapshot = {
        mode,
        text,
        name,
        category,
        privacy,
        circleId,
        asset,
        recordedDraft,
        reusableUpload,
        liveThumbnail: currentProfile?.avatar || photo.mountains,
      };

      void publishGuard.run(scope, async () => {
        setPublishLifecycle((current) =>
          reduceStoryPublishLifecycle(current, {
            type: "start",
            scope,
            fencePreparation: mode === "story" && !storyAttempt.isUnsettled(),
          }),
        );
        setPublishError((current) =>
          current &&
          batch1OperationKey(current.scope) === batch1OperationKey(scope)
            ? null
            : current,
        );
        try {
          await publishAfterAuth(scope, snapshot);
        } finally {
          // A stale operation may release only its own transient feedback/fence;
          // it must not clear a later focus's pending stage or settled draft.
          setPublishLifecycle((current) =>
            reduceStoryPublishLifecycle(current, { type: "settle", scope }),
          );
        }
      });
    };
    requireAuth(startPublish);
  }

  const recorderVisible =
    foreground &&
    recorderScope !== null &&
    batch1OperationIdentityMatches(recorderScope, composerIdentity);

  return (
    <View
      style={[
        { flex: 1, backgroundColor: C.bg },
        createRootSafeAreaInsets(insets),
      ]}
    >
      <ScreenMetadata
        title={
          mode === "circle"
            ? "Create a circle"
            : mode === "live"
              ? "Start a live conversation"
              : mode === "story"
                ? "Share a story"
                : "Share a moment"
        }
      />
      <View style={{ borderBottomWidth: 1, borderColor: C.border }}>
        <View
          style={[
            s.between,
            {
              padding: SPACE[20],
              width: "100%",
              maxWidth: 620,
              alignSelf: "center",
            },
          ]}
        >
          <Wordmark />
          <IconButton
            icon="close"
            onPress={() => {
              if (draftEditingLocked()) return;
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace("/");
              }
            }}
            label="Close composer"
            disabled={isDraftLocked}
          />
        </View>
      </View>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{
            paddingHorizontal: SPACE[20],
            paddingTop: SPACE[20],
            maxWidth: 620,
            width: "100%",
            alignSelf: "center",
            gap: SPACE[20],
            paddingBottom: insets.bottom + 30,
          }}
        >
          <T style={s.eyebrow}>MAKE A LITTLE CONNECTION</T>
          <Heading style={s.title}>
            {mode === "circle"
              ? "Bring your people together."
              : mode === "live"
                ? "A moment, in real time."
                : mode === "story"
                  ? "A little of your day."
                  : "What’s your world today?"}
          </Heading>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            accessibilityLabel="Creation modes"
            accessibilityHint="Swipe sideways to choose Moment, Story, Circle, or Go live"
            contentContainerStyle={{ gap: 8, paddingRight: 4 }}
          >
            <ComposerPill
              title="Moment"
              icon="image-outline"
              selected={mode === "post"}
              onPress={() => selectMode("post")}
              disabled={isDraftLocked}
            />
            <ComposerPill
              title="Story"
              icon="time-outline"
              selected={mode === "story"}
              onPress={() => selectMode("story")}
              disabled={isDraftLocked}
            />
            <ComposerPill
              title="Circle"
              icon="ellipse-outline"
              selected={mode === "circle"}
              onPress={() => selectMode("circle")}
              disabled={isDraftLocked}
            />
            <ComposerPill
              title="Go live"
              icon="radio-outline"
              selected={mode === "live"}
              onPress={() => selectMode("live")}
              disabled={isDraftLocked}
            />
          </ScrollView>
          {creationIssue && authenticated && (
            <View style={[s.card, { padding: 14, gap: 8 }]}>
              <StatusMessage message={creationIssue} tone="error" />
              <Button
                title="Check availability"
                secondary
                onPress={() => {
                  void platformStatus.refetch();
                }}
                disabled={isDraftLocked}
              />
            </View>
          )}
          {publicationIssue && authenticated && (
            <View style={[s.card, { padding: 14, gap: 8 }]}>
              <StatusMessage
                message={publicationIssue}
                tone={
                  publicationStatus.isFetching ||
                  !publicationStatus.isFetchedAfterMount
                    ? "info"
                    : "error"
                }
                testID="create-publication-readiness"
              />
              <Button
                title="Check publishing availability"
                secondary
                disabled={isPublishing || publicationStatus.isFetching}
                onPress={() => {
                  void publicationStatus.refetch();
                }}
              />
            </View>
          )}
          {storyIssue && authenticated && (
            <View style={[s.card, { padding: 14, gap: 8 }]}>
              <StatusMessage
                message={storyIssue}
                tone={
                  storiesStatus.isFetching || !storiesStatus.isFetchedAfterMount
                    ? "info"
                    : "error"
                }
                testID="create-stories-readiness"
              />
              <Button
                title="Check Stories availability"
                secondary
                disabled={isPublishing || storiesStatus.isFetching}
                onPress={() => void storiesStatus.refetch()}
              />
            </View>
          )}
          {authPresentation === "checking" ? (
            <Loading />
          ) : authPresentation === "error" ? (
            <Empty
              headingLevel={2}
              icon="person-outline"
              title="We couldn’t confirm your sign-in."
              text="Check your connection and try again."
              action="Try again"
              onAction={() => void refresh()}
            />
          ) : authPresentation === "guest" || !user ? (
            <Empty
              headingLevel={2}
              icon="person-outline"
              title="Make yourself at home."
              text="Sign in to share something, create your own community, or go live."
              action="Sign in"
              onAction={showLogin}
            />
          ) : (
            <>
              <View style={[s.row, { gap: 12 }]}>
                <UserAvatar
                  uri={currentProfile?.avatar}
                  name={user.name || ""}
                  size={44}
                  userId={user.id}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T
                    style={{ fontWeight: "700", flexShrink: 1 }}
                    numberOfLines={2}
                  >
                    {currentProfile?.name || user.name}
                  </T>
                  <T style={{ fontSize: 12, color: C.muted }}>
                    A little more you.
                  </T>
                </View>
              </View>
              {(mode === "circle" || mode === "live") && (
                <Input
                  value={name}
                  onChangeText={changeName}
                  label={
                    mode === "circle" ? "CIRCLE NAME" : "LIVE SESSION TITLE"
                  }
                  placeholder={
                    mode === "circle"
                      ? "e.g. Sunday Coffee Club"
                      : "What are we talking about?"
                  }
                  editable={!isDraftLocked}
                  {...controlAccessibilityProps({ disabled: isDraftLocked })}
                />
              )}
              <Input
                value={text}
                onChangeText={setText}
                multiline
                label={
                  mode === "circle"
                    ? "ABOUT YOUR CIRCLE"
                    : mode === "live"
                      ? "DESCRIPTION"
                      : mode === "story"
                        ? "YOUR STORY"
                        : "YOUR MOMENT"
                }
                placeholder={
                  mode === "circle"
                    ? "What brings your people together?"
                    : "A thought, a story, something worth sharing…"
                }
                editable={!isDraftLocked}
                {...controlAccessibilityProps({ disabled: isDraftLocked })}
              />
              {mode === "story" && (
                <View testID="create-story-details" style={{ gap: SPACE[6] }}>
                  <T
                    variant="meta"
                    style={{
                      color:
                        storyTextCodePoints(text.trim()) >
                        STORY_TEXT_MAX_CODE_POINTS
                          ? C.coral
                          : C.secondary,
                    }}
                  >
                    {storyTextCodePoints(text.trim())} /{" "}
                    {STORY_TEXT_MAX_CODE_POINTS} characters
                  </T>
                  <T variant="meta" style={{ color: C.secondary }}>
                    Disappears after 24 hours
                  </T>
                  <T variant="caption" style={{ color: C.muted }}>
                    Your story stops being visible after 24 hours. This does not
                    promise deletion of the uploaded file.
                  </T>
                </View>
              )}
              {mode === "circle" ? (
                <>
                  <T style={s.eyebrow}>WHAT BRINGS YOU TOGETHER?</T>
                  <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
                    {[
                      "Lifestyle",
                      "Outdoors",
                      "Design",
                      "Photography",
                      "Fitness",
                      "Music",
                      "Food",
                    ].map((item) => (
                      <ComposerPill
                        key={item}
                        title={item}
                        selected={category === item}
                        onPress={() => changeCategory(item)}
                        disabled={isDraftLocked}
                      />
                    ))}
                  </View>
                  <T style={s.eyebrow}>WHO CAN JOIN?</T>
                  <View style={[s.row, { gap: 9, flexWrap: "wrap" }]}>
                    <ComposerPill
                      title="Public · anyone can join"
                      icon="globe-outline"
                      selected={privacy === "public"}
                      onPress={() => changePrivacy("public")}
                      disabled={isDraftLocked}
                      privacyPill
                    />
                    <ComposerPill
                      title="Private · approval needed"
                      icon="lock-closed-outline"
                      selected={privacy === "private"}
                      onPress={() => changePrivacy("private")}
                      disabled={isDraftLocked}
                      privacyPill
                    />
                  </View>
                </>
              ) : (
                <>
                  <T style={s.eyebrow}>SHARE WITH</T>
                  <ScrollView
                    showsVerticalScrollIndicator={false}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8 }}
                  >
                    <ComposerPill
                      title={
                        mode === "story" ? "All signed-in people" : "Everyone"
                      }
                      selected={!circleId}
                      onPress={() => changeCircleId(undefined)}
                      disabled={isDraftLocked}
                    />
                    {visibleCircles
                      ?.filter((item) => item.joined)
                      .map((item) => (
                        <ComposerPill
                          key={item.id}
                          title={item.name}
                          selected={circleId === item.id}
                          onPress={() => changeCircleId(item.id)}
                          disabled={isDraftLocked}
                        />
                      ))}
                  </ScrollView>
                  {mode === "story" && recipient.kind === "everyone" && (
                    <T variant="meta" style={{ color: C.secondary }}>
                      Audience: all signed-in people. Guests cannot watch
                      stories.
                    </T>
                  )}
                  {recipient.kind === "selected" && (
                    <T style={{ color: C.secondary, fontSize: 12 }}>
                      Selected circle: {recipient.name}.
                      {mode === "story"
                        ? " Only approved circle members can watch."
                        : ""}
                    </T>
                  )}
                  {recipient.kind === "resolving" && (
                    <StatusMessage
                      message="Finding your selected circle…"
                      tone="info"
                      testID="create-recipient-status"
                    />
                  )}
                  {recipient.kind === "error" && (
                    <View style={{ gap: 10 }}>
                      <StatusMessage
                        message={
                          mode === "story"
                            ? "Couldn't load the selected circle. Retry or explicitly choose All signed-in people."
                            : "Couldn't load the selected circle. Retry or choose Everyone."
                        }
                        tone="error"
                        testID="create-recipient-status"
                      />
                      <Button
                        title="Retry selected circle"
                        secondary
                        disabled={isPublishing || !recipientCanRetry}
                        onPress={() => {
                          void circles.refetch();
                        }}
                      />
                    </View>
                  )}
                  {recipient.kind === "unavailable" && (
                    <StatusMessage
                      message={
                        mode === "story"
                          ? "Selected circle is unavailable. Choose All signed-in people or another approved circle; your selected audience has not changed."
                          : "Selected circle is unavailable. Choose Everyone or another circle."
                      }
                      tone="error"
                      testID="create-recipient-status"
                    />
                  )}
                </>
              )}
              {(mode === "post" || mode === "story") &&
                Platform.OS !== "web" && (
                  <View style={{ gap: SPACE[10] }}>
                    <Button
                      title="Record video"
                      icon="videocam-outline"
                      secondary
                      disabled={isDraftLocked || !!creationIssue || !foreground}
                      onPress={recordVideo}
                    />
                    <T variant="meta" style={{ color: C.secondary }}>
                      30s or 60s · 720p where supported · up to{" "}
                      {Math.min(20, maxUploadMb)} MiB. Capture may stop sooner
                      at the size limit.
                    </T>
                  </View>
                )}
              {mode !== "live" && asset?.type === "video" && (
                <View style={[s.card, { padding: 14, gap: 12 }]}>
                  <RecordedVideoPreview
                    key={asset.uri}
                    uri={asset.uri}
                    disabled={isDraftLocked || recorderScope !== null}
                  />
                  {recordedDraft && (
                    <T style={{ fontSize: 12, color: C.secondary }}>
                      {(recordedDraft.durationMs / 1000).toFixed(1)}s ·{" "}
                      {recordedDraft.width} × {recordedDraft.height} ·{" "}
                      {(recordedDraft.fileSize / (1024 * 1024)).toFixed(1)} MiB
                    </T>
                  )}
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}
                  >
                    <Button
                      title="Change video"
                      secondary
                      disabled={isDraftLocked}
                      onPress={pickMedia}
                    />
                    {recordedDraft && Platform.OS !== "web" && (
                      <Button
                        title="Retake video"
                        secondary
                        disabled={isDraftLocked}
                        onPress={retakeRecordedVideo}
                      />
                    )}
                    <Button
                      title="Remove video"
                      secondary
                      disabled={isDraftLocked}
                      onPress={() => {
                        if (!draftEditingLocked()) clearSelectedMedia();
                      }}
                    />
                  </View>
                </View>
              )}
              {mode !== "live" && asset?.type !== "video" && (
                <Pressable
                  onPress={pickMedia}
                  accessibilityRole="button"
                  accessibilityLabel={
                    asset
                      ? "Change selected photo"
                      : `Add ${mode === "circle" ? "a cover photo" : "a photo or video"}`
                  }
                  {...controlAccessibilityProps({ disabled: isDraftLocked })}
                  disabled={isDraftLocked}
                  style={{
                    backgroundColor: C.paper,
                    borderWidth: 1,
                    borderStyle: "dashed",
                    borderColor: "#CFD3C5",
                    borderRadius: 16,
                    padding: asset ? 0 : SPACE[24],
                    alignItems: "center",
                    gap: SPACE[10],
                    overflow: "hidden",
                    opacity: isDraftLocked ? 0.55 : 1,
                  }}
                >
                  {asset ? (
                    <>
                      <Image
                        source={{ uri: asset.uri }}
                        style={{ width: "100%", height: 210 }}
                        contentFit="cover"
                      />
                      <T style={{ padding: 12, color: C.action, fontSize: 12 }}>
                        Change photo
                      </T>
                    </>
                  ) : (
                    <>
                      <Icon name="images-outline" color={C.action} size={27} />
                      <T style={{ fontWeight: "600", color: C.action }}>
                        Add{" "}
                        {mode === "circle"
                          ? "a cover photo"
                          : "a photo or video"}
                      </T>
                      {(mode === "post" || mode === "story") &&
                        Platform.OS === "web" && (
                          <T
                            variant="body"
                            style={{ color: C.secondary, textAlign: "center" }}
                          >
                            Choose a photo or existing MP4.
                          </T>
                        )}
                      <T
                        variant="meta"
                        style={{ color: C.muted, textAlign: "center" }}
                      >
                        JPEG, PNG, WebP or MP4 · up to {maxUploadMb} MiB
                      </T>
                    </>
                  )}
                </Pressable>
              )}
              {mode !== "live" && asset && asset.type !== "video" && (
                <Button
                  title="Remove photo"
                  secondary
                  disabled={isDraftLocked}
                  onPress={() => {
                    if (!draftEditingLocked()) clearSelectedMedia();
                  }}
                />
              )}
              {mode === "live" && (
                <View
                  style={{
                    padding: 16,
                    backgroundColor: C.sage,
                    borderRadius: 13,
                    gap: 7,
                  }}
                >
                  <T style={{ fontWeight: "600", fontSize: 12 }}>
                    Camera on. Conversation open.
                  </T>
                  <T style={{ color: C.secondary, fontSize: 12 }}>
                    Live video uses your camera and microphone. On iOS and
                    Android, a native development or release build is required;
                    Expo Go cannot broadcast WebRTC video.
                  </T>
                </View>
              )}
              {visiblePublishError && (
                <View style={[s.card, { padding: 14, gap: 10 }]}>
                  <StatusMessage
                    message={visiblePublishError}
                    tone="error"
                    style={{ fontSize: 13, lineHeight: 19 }}
                  />
                  <Button
                    title="Retry publication"
                    secondary
                    disabled={
                      isPublishing ||
                      !!publicationIssue ||
                      (!canReconcileStory &&
                        (!!storyIssue || !recipientAllowsPublish))
                    }
                    onPress={publish}
                  />
                </View>
              )}
              <Button
                title={
                  mode === "post"
                    ? publishUncertain
                      ? "Retry publication"
                      : "Publish your moment"
                    : mode === "story"
                      ? publishUncertain
                        ? "Retry publication"
                        : "Publish your story"
                      : mode === "circle"
                        ? "Create your circle"
                        : "Start live session"
                }
                icon={mode === "live" ? "radio-outline" : "arrow-up-outline"}
                loading={isPublishing}
                disabled={
                  !!publicationIssue ||
                  isPublishing ||
                  (!canReconcileStory &&
                    (!!creationIssue ||
                      !!storyIssue ||
                      !recipientAllowsPublish))
                }
                onPress={publish}
              />
              {isPublishing && (
                <StatusMessage
                  message={
                    publishStage === "publishing"
                      ? mode === "story"
                        ? "Publishing your story…"
                        : "Publishing your moment…"
                      : "Preparing and uploading encrypted media…"
                  }
                  tone="info"
                />
              )}
              <T style={{ color: C.muted, fontSize: 12, textAlign: "center" }}>
                A kind word goes a long way. Keep your circle welcoming.
              </T>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <Modal
        accessibilityLabel="Record a video"
        visible={recorderVisible}
        animationType="slide"
        onRequestClose={() => {
          if (recorderScope) closeRecorder(recorderScope);
        }}
      >
        {recorderVisible && recorderScope && (
          <View
            style={{
              flex: 1,
              backgroundColor: C.bg,
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
              paddingLeft: insets.left,
              paddingRight: insets.right,
            }}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                padding: 14,
                maxWidth: 620,
                width: "100%",
                alignSelf: "center",
              }}
            >
              <VideoRecorder
                key={batch1OperationKey(recorderScope)}
                maxBytes={Math.min(20, maxUploadMb) * 1024 * 1024}
                onUse={(draft) => acceptRecording(draft, recorderScope)}
                onClose={() => closeRecorder(recorderScope)}
              />
            </ScrollView>
          </View>
        )}
      </Modal>
    </View>
  );
}
