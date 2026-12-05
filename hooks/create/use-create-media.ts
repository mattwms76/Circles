import { useState } from "react";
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
import { compressedVideoBase64 } from "@/lib/video-compression";
import { createVideoPosterBase64 } from "@/lib/video-poster";
import { ComposerPublishSnapshot } from "../../components/composer-pill";
import type { useCreateBase } from "./use-create-base";
import type { useCreateLifecycle } from "./use-create-lifecycle";
import type { useCreateGuards } from "./use-create-guards";
import { t } from "../../lib/i18n";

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
  const [pendingMode, setPendingMode] = useState<CreateMode | null>(null);
  function changeCircleId(value: number | undefined) {
    if (!canEditDraft()) return;
    if (value !== circleId) {
      // Audience authority invalidates uploaded reuse, never local draft ownership.
      setReusableUpload(null);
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
  function applyMode(nextMode: CreateMode) {
    if (nextMode !== mode) {
      setReusableUpload(null);
      closeRecorder();
      setComposerRevision((current) => current + 1);
    }
    setMode(nextMode);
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
    if (nextMode !== mode && asset) {
      let compatible = true;
      try {
        if (nextMode === "circle" || nextMode === "live")
          compatible = isCircleCoverMime(supportedMime(asset));
      } catch {
        compatible = false;
      }
      if (!compatible) {
        setPendingMode(nextMode);
        return;
      }
    }
    applyMode(nextMode);
  }
  function keepMode() {
    setPendingMode(null);
  }
  function discardMediaAndChangeMode() {
    if (!canEditDraft() || pendingMode === null) return;
    const nextMode = pendingMode;
    clearSelectedMedia();
    setPendingMode(null);
    applyMode(nextMode);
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
      notify(t("create.photoLibraryCouldNotOpenCheck"), "error");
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

    const maxBytes = maxUploadMb * 1024 * 1024;
    // Native builds re-encode videos to ~720p H.264 first; null means upload the original
    // (web, Expo Go, encoder failure or no saving).
    const compressed =
      snapshot.asset.type === "video" && mimeType === "video/mp4"
        ? await compressedVideoBase64(
            {
              uri: snapshot.asset.uri,
              fileSize: snapshot.asset.fileSize,
            },
            {
              maxBytes,
              ...(recorded
                ? {
                    recording: {
                      maxDurationSeconds: recorded.maxDurationSeconds,
                    },
                  }
                : {}),
            },
          )
        : null;
    if (!publishScopeIsCurrent(scope)) return null;
    const base64 =
      compressed ??
      (recorded
        ? await recordedVideoBase64(recorded, maxBytes)
        : await assetBase64(snapshot.asset));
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
  /**
   * Uploads one poster frame for a video post. Poster failure never blocks publishing: the post
   * goes out without one and feeds show a plain play card. The result (including a failure) is
   * cached with the video upload so a retry sends the identical payload.
   */
  async function uploadVideoPoster(
    snapshot: ComposerPublishSnapshot,
    scope: Batch1OperationScope,
    mediaUrl: string | undefined,
  ): Promise<string | undefined | null> {
    if (
      snapshot.mode !== "post" ||
      !mediaUrl ||
      !snapshot.asset ||
      snapshot.asset.type !== "video"
    )
      return undefined;
    const key = mediaUploadKey({
      uri: snapshot.asset.uri,
      mimeType: supportedMime(snapshot.asset),
      fileSize: snapshot.asset.fileSize,
    });
    const reusable = snapshot.reusableUpload;
    if (
      reusable?.key === key &&
      reusable.url === mediaUrl &&
      reusable.poster !== undefined
    )
      return reusable.poster ?? undefined;
    let poster: string | undefined;
    try {
      const frame = await createVideoPosterBase64(snapshot.asset.uri);
      if (frame && publishScopeIsCurrent(scope)) {
        const result = await upload.mutateAsync({
          base64: frame,
          mimeType: "image/jpeg",
          purpose: "videoPoster",
        });
        poster = result.url;
      }
    } catch {
      poster = undefined;
    }
    if (!publishScopeIsCurrent(scope)) return null;
    setReusableUpload((current) =>
      current?.key === key && current.url === mediaUrl
        ? { ...current, poster: poster ?? null }
        : current,
    );
    return poster;
  }

  return {
    acceptRecording,
    changeCircleId,
    clearSelectedMedia,
    pendingMode,
    keepMode,
    discardMediaAndChangeMode,
    pickMedia,
    recordVideo,
    retakeRecordedVideo,
    selectMode,
    uploadAsset,
    uploadVideoPoster,
  };
}
