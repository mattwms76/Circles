import { useMemo, useRef, useState } from "react";
import * as ImagePicker from "expo-image-picker";
import {
  batch1OperationIdentityMatches,
  createBatch1OperationGuard,
  createBatch1OperationInstance,
  type Batch1OperationScope,
} from "@/lib/batch1-mutation-feedback";
import { type ReusableUpload } from "@/lib/feed-ui-helpers";
import { INTRODUCTION_DRAFT } from "@/shared/onboarding";
import { canPrefillIntroduction } from "@/lib/onboarding-introduction";
import { useForegroundState } from "@/hooks/use-foreground-state";
import type { RecordedVideoDraft } from "@/shared/recorded-video";
import { createPostPublishAttemptTracker } from "@/lib/post-publish-attempt";
import {
  createStoryPublishAttemptTracker,
  unsettledStoryPublishAttemptForViewer,
} from "../../lib/story-publish-attempt";
import {
  createStoryPublishLifecycle,
  storyPublishLifecycleIsBusy,
} from "../../lib/story-publish-lifecycle";
import {
  ComposerPublishError,
  composerResourceId,
} from "../../components/composer-pill";
import type { useCreateBase } from "./use-create-base";

export function useCreateLifecycle(
  ctx: Pick<
    ReturnType<typeof useCreateBase>,
    | "authenticated"
    | "circleId"
    | "draftText"
    | "introductionRequested"
    | "introductionTarget"
    | "mode"
    | "textEdited"
    | "user"
  >,
) {
  const {
    authenticated,
    circleId,
    draftText,
    introductionRequested,
    introductionTarget,
    mode,
    textEdited,
    user,
  } = ctx;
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
  const disableDraftPreventionRef = useRef<() => void>(() => undefined);
  const [draftCompleted, setDraftCompleted] = useState(false);
  function markDraftCompleted() {
    setDraftCompleted(true);
    disableDraftPreventionRef.current();
  }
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

  return {
    accountId,
    asset,
    canReconcileStory,
    composerIdentity,
    draftCompleted,
    disableDraftPreventionRef,
    markDraftCompleted,
    focusedRef,
    foreground,
    foregroundRef,
    isDraftLocked,
    isPublishing,
    mountedRef,
    operationInstance,
    postAttempt,
    publishGuard,
    publishStage,
    publishUncertain,
    recordedDraft,
    recordedDraftRef,
    recorderScope,
    recorderScopeRef,
    reusableUpload,
    scopeRef,
    setAsset,
    setComposerRevision,
    setPublishError,
    setPublishLifecycle,
    setPublishUncertain,
    setRecordedDraft,
    setRecorderScope,
    setReusableUpload,
    storyAttempt,
    text,
    visiblePublishError,
  };
}
