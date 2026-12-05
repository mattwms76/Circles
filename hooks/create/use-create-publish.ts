import {
  batch1OperationIdentityMatches,
  batch1OperationKey,
} from "@/lib/batch1-mutation-feedback";
import { photo } from "@/components/circles-ui";
import {
  reduceStoryPublishLifecycle,
  storyPublishPreparationIsFenced,
} from "../../lib/story-publish-lifecycle";
import { ComposerPublishSnapshot } from "../../components/composer-pill";
import type { useCreateBase } from "./use-create-base";
import type { useCreateLifecycle } from "./use-create-lifecycle";
import type { useCreateFocus } from "./use-create-focus";
import type { useCreateGuards } from "./use-create-guards";
import type { useCreateSubmit } from "./use-create-submit";

export function useCreatePublish(
  ctx: Pick<
    ReturnType<typeof useCreateBase>,
    "category" | "circleId" | "mode" | "name" | "privacy" | "requireAuth"
  > &
    Pick<
      ReturnType<typeof useCreateLifecycle>,
      | "asset"
      | "canReconcileStory"
      | "composerIdentity"
      | "foreground"
      | "foregroundRef"
      | "publishGuard"
      | "recordedDraft"
      | "recorderScope"
      | "reusableUpload"
      | "scopeRef"
      | "setPublishError"
      | "setPublishLifecycle"
      | "storyAttempt"
      | "postAttempt"
      | "publishUncertain"
      | "text"
    > &
    Pick<
      ReturnType<typeof useCreateFocus>,
      "currentProfile" | "recipientAllowsPublish"
    > &
    Pick<ReturnType<typeof useCreateGuards>, "publishScopeIsCurrent"> &
    Pick<ReturnType<typeof useCreateSubmit>, "publishAfterAuth">,
) {
  const {
    asset,
    canReconcileStory,
    category,
    circleId,
    composerIdentity,
    currentProfile,
    foreground,
    foregroundRef,
    mode,
    name,
    privacy,
    publishAfterAuth,
    publishGuard,
    publishScopeIsCurrent,
    recipientAllowsPublish,
    recordedDraft,
    recorderScope,
    requireAuth,
    reusableUpload,
    scopeRef,
    setPublishError,
    setPublishLifecycle,
    storyAttempt,
    postAttempt,
    publishUncertain,
    text,
  } = ctx;
  function publish() {
    if (
      !foregroundRef.current ||
      (!recipientAllowsPublish &&
        !canReconcileStory &&
        !postAttempt.isUnsettled())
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

  return {
    publish,
    recorderVisible,
    canReconcilePost: mode === "post" && publishUncertain,
  };
}
