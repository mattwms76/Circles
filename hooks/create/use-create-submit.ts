import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { type Batch1OperationScope } from "@/lib/batch1-mutation-feedback";
import { validateComposerDraft } from "@/lib/feed-ui-helpers";
import { C, photo } from "@/components/circles-ui";
import {
  invalidateCircleDirectories,
  invalidatePostFeeds,
} from "@/lib/source-query-invalidation";
import { platformCreationIssue } from "@/lib/platform-feature-ui";
import { shouldKeepPostPublishAttemptUnsettled } from "@/lib/post-publish-attempt";
import { postPublishErrorMessage } from "@/lib/post-publish-error";
import {
  isStoryCreateResultForViewer,
  shouldKeepStoryPublishAttemptUnsettled,
  unsettledStoryPublishAttemptForViewer,
} from "../../lib/story-publish-attempt";
import { reduceStoryPublishLifecycle } from "../../lib/story-publish-lifecycle";
import { STORIES_UNAVAILABLE_MESSAGE } from "../../shared/stories";
import { ComposerPublishSnapshot } from "../../components/composer-pill";
import type { useCreateBase } from "./use-create-base";
import type { useCreateLifecycle } from "./use-create-lifecycle";
import type { useCreateGuards } from "./use-create-guards";
import type { useCreateMedia } from "./use-create-media";
import { getConnectivity } from "../../lib/connectivity";
import { enqueueOfflineDraft } from "../../lib/offline-draft-outbox";
import { isUploadCancelled } from "../../lib/upload-progress";
import { t } from "../../lib/i18n";

export function useCreateSubmit(
  ctx: Pick<
    ReturnType<typeof useCreateBase>,
    | "circle"
    | "circles"
    | "live"
    | "notify"
    | "platformStatus"
    | "post"
    | "promptResponse"
    | "publicationStatus"
    | "allowLeave"
    | "router"
    | "storiesStatus"
    | "story"
  > &
    Pick<
      ReturnType<typeof useCreateLifecycle>,
      | "postAttempt"
      | "setPublishError"
      | "setPublishLifecycle"
      | "setPublishUncertain"
      | "storyAttempt"
    > &
    Pick<
      ReturnType<typeof useCreateGuards>,
      "publishScopeIsCurrent" | "utils"
    > &
    Pick<
      ReturnType<typeof useCreateMedia>,
      | "clearSelectedMedia"
      | "uploadAsset"
      | "uploadExtraAssets"
      | "uploadVideoPoster"
    >,
) {
  const {
    circle,
    circles,
    clearSelectedMedia,
    live,
    notify,
    platformStatus,
    post,
    postAttempt,
    promptResponse,
    publicationStatus,
    publishScopeIsCurrent,
    router,
    allowLeave,
    setPublishError,
    setPublishLifecycle,
    setPublishUncertain,
    uploadExtraAssets,
    storiesStatus,
    story,
    storyAttempt,
    uploadAsset,
    uploadVideoPoster,
    utils,
  } = ctx;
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
      const message = t("create.liveBroadcastingNeedsACirclesDevelopment");
      if (publishScopeIsCurrent(scope)) {
        setPublishError({ scope, message });
        notify(message, "error");
      }
      return;
    }
    // Offline, text-only and not a prompt reply: keep the moment and publish it on reconnect.
    // The draft id is the retry-safe publish id, so a replay cannot post it twice.
    if (
      snapshot.mode === "post" &&
      !snapshot.asset &&
      !pendingStory &&
      !(promptResponse && snapshot.circleId) &&
      scope.accountId !== null &&
      getConnectivity() === "offline" &&
      enqueueOfflineDraft(scope.accountId, {
        id: Crypto.randomUUID(),
        kind: "post",
        text: snapshot.text.trim(),
        circleId: snapshot.circleId ?? null,
      })
    ) {
      clearSelectedMedia();
      notify(t("create.momentSavedWillSendWhenBack"), "success");
      allowLeave();
      router.back();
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
        notify(t("create.yourStoryIsSharedItDisappears"), "success");
        allowLeave();
        router.replace(`/stories/${result.viewerId}?storyId=${result.storyId}`);
      } else if (snapshot.mode === "post") {
        const mediaPoster = await uploadVideoPoster(snapshot, scope, media);
        if (mediaPoster === null || !publishScopeIsCurrent(scope)) return;
        const mediaExtras = await uploadExtraAssets(snapshot, scope);
        if (mediaExtras === null || !publishScopeIsCurrent(scope)) return;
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
            ...(mediaPoster ? { mediaPoster } : {}),
            ...(mediaExtras.length ? { mediaExtras } : {}),
            ...(promptResponse && snapshot.circleId
              ? { promptResponse: true }
              : {}),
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
        if (promptResponse && snapshot.circleId) {
          void utils.circleHome.prompt.invalidate({
            circleId: snapshot.circleId,
          });
        }
        notify(t("create.yourMomentIsOutInThe"), "success");
        allowLeave();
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
        notify(t("create.aNewCircleANewBeginning"), "success");
        allowLeave();
        router.replace(`/circle/${result.id}`);
      } else {
        const result = await live.mutateAsync({
          title: snapshot.name.trim(),
          circleId: snapshot.circleId,
          thumbnail: media || snapshot.liveThumbnail,
        });
        if (!publishScopeIsCurrent(scope)) return;
        allowLeave();
        router.replace(`/live/${result.id}?host=1`);
      }
    } catch (error) {
      if (!publishScopeIsCurrent(scope)) return;
      if (isUploadCancelled(error)) {
        // Cancelled while sending the media: nothing was published and the draft is untouched.
        setPublishUncertain(false);
        const message = t("create.uploadCancelledDraftKept");
        setPublishError({ scope, message });
        notify(message, "info");
        return;
      }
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
          ? t("create.storyPublicationHasntBeenConfirmedYour")
          : t("create.publicationHasntBeenConfirmedYourDraft")
        : postPublishErrorMessage(error);
      setPublishError({ scope, message });
      notify(message, "error");
    }
  }

  return { publishAfterAuth };
}
