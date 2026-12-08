import * as ImagePicker from "expo-image-picker";
import { assetBase64, supportedMime } from "@/lib/media";
import { splitMultiPhotoSelection } from "@/lib/multi-photo-selection";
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
import { trackUpload } from "../../lib/upload-progress";
import {
  nativeVideoTrimPreferred,
  videoTrimIssue,
  VIDEO_TRIM_MAX_MS,
} from "../../lib/video-trim";
import { Platform } from "react-native";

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
      | "setExtraAssets"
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
    setExtraAssets,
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
    setExtraAssets([]);
    setReusableUpload(null);
    postAttempt.clear();
    storyAttempt.clear();
  }
  function removeExtraAsset(index: number) {
    if (!canEditDraft()) return;
    setExtraAssets((current) => current.filter((_, i) => i !== index));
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
          notify(t("create.circleCoversNeedAJpegPng"), "error");
        }
      } catch {
        clearSelectedMedia();
        notify(t("create.chooseASupportedCoverPhotoFor"), "error");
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
      const preferNativeTrim = nativeVideoTrimPreferred(Platform.OS);
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes:
          pickerSnapshot.mode === "circle" ? ["images"] : ["images", "videos"],
        quality: 0.8,
        base64: true,
        // Native OS trim UI for videos on iOS/Android. Post mode also allows
        // multi-photo selection; ImagePicker ignores allowsEditing then.
        allowsEditing:
          pickerSnapshot.mode !== "circle" && preferNativeTrim,
        ...(pickerSnapshot.mode === "post"
          ? { allowsMultipleSelection: true, selectionLimit: 10 }
          : {}),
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
      const multi = splitMultiPhotoSelection(result.assets);
      const nextAsset = (multi?.primary ??
        result.assets[0]) as ImagePicker.ImagePickerAsset | undefined;
      if (!nextAsset) return;
      const validation = validateA26PickedComposerMedia({
        asset: nextAsset,
        mode: pickerSnapshot.mode,
        maxUploadMb: pickerSnapshot.maxUploadMb,
      });
      if (validation.kind === "invalid") {
        notify(validation.message, "error");
        return;
      }
      if (nextAsset.type === "video") {
        const rawDuration = nextAsset.duration;
        const durationMs =
          typeof rawDuration === "number" && Number.isFinite(rawDuration)
            ? // ImagePicker reports seconds on some platforms and ms on others.
              rawDuration > 1000
              ? rawDuration
              : rawDuration * 1000
            : undefined;
        if (typeof durationMs === "number") {
          const trimIssue = videoTrimIssue({
            startMs: 0,
            endMs: durationMs,
            durationMs,
          });
          if (trimIssue) {
            notify(trimIssue, "error");
            return;
          }
        }
      }
      // Validate extras the same way; drop any that fail without blocking the primary.
      const extras: ImagePicker.ImagePickerAsset[] = [];
      for (const candidate of multi?.extras ?? []) {
        const asset = candidate as ImagePicker.ImagePickerAsset;
        const extraValidation = validateA26PickedComposerMedia({
          asset,
          mode: pickerSnapshot.mode,
          maxUploadMb: pickerSnapshot.maxUploadMb,
        });
        if (extraValidation.kind === "valid") extras.push(asset);
      }
      clearSelectedMedia();
      setAsset(nextAsset);
      setExtraAssets(extras);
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
    const result = await trackUpload(() =>
      upload.mutateAsync({
        base64,
        mimeType,
        ...(recorded
          ? {
              recording: {
                maxDurationSeconds: recorded.maxDurationSeconds,
              },
            }
          : {}),
      }),
    );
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

  /** Uploads extra photos for a multi-photo post; returns managed URLs in order. */
  async function uploadExtraAssets(
    snapshot: ComposerPublishSnapshot,
    scope: Batch1OperationScope,
  ): Promise<string[] | null> {
    const extras = snapshot.extraAssets ?? [];
    if (!extras.length) return [];
    if (snapshot.mode !== "post" || snapshot.asset?.type === "video") return [];
    const urls: string[] = [];
    for (const extra of extras) {
      const mimeType = supportedMime(extra);
      if (!mimeType.startsWith("image/")) continue;
      const base64 = await assetBase64(extra);
      if (!publishScopeIsCurrent(scope)) return null;
      const result = await trackUpload(() =>
        upload.mutateAsync({ base64, mimeType }),
      );
      if (!publishScopeIsCurrent(scope)) return null;
      urls.push(result.url);
    }
    return urls;
  }

  return {
    acceptRecording,
    changeCircleId,
    clearSelectedMedia,
    pickMedia,
    recordVideo,
    removeExtraAsset,
    retakeRecordedVideo,
    selectMode,
    uploadAsset,
    uploadExtraAssets,
    uploadVideoPoster,
  };
}
