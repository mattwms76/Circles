import * as ImagePicker from "expo-image-picker";
import { assetBase64, supportedMime } from "@/lib/media";
import { validateA26PickedComposerMedia } from "../../lib/circle-ui";
import { type Batch1OperationScope } from "@/lib/batch1-mutation-feedback";
import {
  isCircleCoverMime,
  mediaUploadKey,
  reusableUploadUrl,
  type CreateMode,
} from "@/lib/feed-ui-helpers";

import { platformCreationIssue } from "@/lib/platform-feature-ui";
import type { RecordedVideoDraft } from "@/shared/recorded-video";
import {
  deleteRecordedVideo,
  recordedVideoBase64,
} from "@/lib/recorded-video-files";
import { ComposerPublishSnapshot } from "../../components/composer-pill";
import type { useCreateBase } from "./use-create-base";
import type { useCreateLifecycle } from "./use-create-lifecycle";
import type { useCreateGuards } from "./use-create-guards";

export function useCreateMedia(
  ctx: Pick<
    ReturnType<typeof useCreateBase>,
    | "authState"
    | "circleId"
    | "mode"
    | "notify"
    | "setCircleId"
    | "setMode"
    | "upload"
  > &
    Pick<
      ReturnType<typeof useCreateLifecycle>,
      | "asset"
      | "foregroundRef"
      | "postAttempt"
      | "recordedDraftRef"
      | "recorderScopeRef"
      | "scopeRef"
      | "setAsset"
      | "setComposerRevision"
      | "setRecordedDraft"
      | "setRecorderScope"
      | "setReusableUpload"
      | "storyAttempt"
    > &
    Pick<
      ReturnType<typeof useCreateGuards>,
      | "canEditDraft"
      | "closeRecorder"
      | "maxUploadMb"
      | "publishScopeIsCurrent"
      | "recorderScopeMatches"
      | "visiblePlatformStatus"
    >,
) {
  const {
    asset,
    authState,
    canEditDraft,
    circleId,
    closeRecorder,
    foregroundRef,
    maxUploadMb,
    mode,
    notify,
    postAttempt,
    publishScopeIsCurrent,
    recordedDraftRef,
    recorderScopeMatches,
    recorderScopeRef,
    scopeRef,
    setAsset,
    setCircleId,
    setComposerRevision,
    setMode,
    setRecordedDraft,
    setRecorderScope,
    setReusableUpload,
    storyAttempt,
    upload,
    visiblePlatformStatus,
  } = ctx;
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

  return {
    acceptRecording,
    changeCircleId,
    clearSelectedMedia,
    pickMedia,
    recordVideo,
    retakeRecordedVideo,
    selectMode,
    uploadAsset,
  };
}
