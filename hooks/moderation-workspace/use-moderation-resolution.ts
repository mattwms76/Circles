import { appealDraftState } from "../../lib/design-d6-appeal-outcome";
import { MODERATION_NOTE_MAX } from "../../shared/moderation";
import { useCallback } from "react";
import { Alert, Platform } from "react-native";
import { type ModerationDecision } from "@/shared/moderation";
import {
  isConfirmedModerationAuthorityLoss,
  serializeModerationNote,
} from "@/lib/moderation-ui";
import {
  invalidateModerationViews,
  invalidatePostFeeds,
} from "@/lib/source-query-invalidation";

import { isModerationConflict } from "../../components/moderation-workspace-parts";
import type { useModerationBase } from "./use-moderation-base";
import type { useModerationData } from "./use-moderation-data";
import type { useModerationAuthority } from "./use-moderation-authority";
import { t } from "../../lib/i18n";

export function useModerationResolution(
  ctx: Pick<
    ReturnType<typeof useModerationBase>,
    | "authorityEpochRef"
    | "circleId"
    | "note"
    | "pendingDecision"
    | "scopeKey"
    | "selectedCaseId"
    | "setNote"
    | "setPendingDecision"
    | "setResolutionStatus"
    | "setWebRemoveConfirmation"
    | "utils"
    | "viewerId"
    | "webRemoveConfirmation"
  > &
    Pick<
      ReturnType<typeof useModerationData>,
      "detail" | "detailState" | "queue" | "resolve"
    > &
    Pick<
      ReturnType<typeof useModerationAuthority>,
      "authorityLocked" | "isCurrentCase" | "latchAuthorityLoss"
    >,
) {
  const {
    authorityEpochRef,
    authorityLocked,
    circleId,
    detail,
    detailState,
    isCurrentCase,
    latchAuthorityLoss,
    note,
    pendingDecision,
    queue,
    resolve,
    scopeKey,
    selectedCaseId,
    setNote,
    setPendingDecision,
    setResolutionStatus,
    setWebRemoveConfirmation,
    utils,
    viewerId,
    webRemoveConfirmation,
  } = ctx;
  const refreshResolvedCase = useCallback(
    async (
      capturedScope: string,
      caseId: number,
      capturedAuthorityEpoch: number,
    ): Promise<boolean> => {
      if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
        return false;
      }
      await invalidateModerationViews(utils);
      if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
        return false;
      }

      // The case views must be freshly scoped before pendingDecision can release controls.
      const [detailResult, queueResult] = await Promise.all([
        detail.refetch(),
        queue.refetch(),
      ]);
      if (
        isConfirmedModerationAuthorityLoss(detailResult.error) ||
        isConfirmedModerationAuthorityLoss(queueResult.error)
      ) {
        latchAuthorityLoss();
        return false;
      }
      if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
        return false;
      }

      // A resolution can remove the current post. Refresh every active feed source as well.
      await invalidatePostFeeds(utils);
      return isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch);
    },
    [detail, isCurrentCase, latchAuthorityLoss, queue, utils],
  );
  const submitResolution = useCallback(
    (decision: ModerationDecision) => {
      const caseId = selectedCaseId;
      const item = detailState.detail?.item;
      if (
        !caseId ||
        !item ||
        authorityLocked ||
        !detailState.isAuthorityAvailable ||
        !item.canResolve ||
        pendingDecision ||
        !isCurrentCase(scopeKey, caseId)
      ) {
        return;
      }

      const draft = appealDraftState(note, MODERATION_NOTE_MAX);
      if (draft.overLimit) {
        // The form already announces the precise repair; do not duplicate that status here.
        return;
      }

      const capturedScope = scopeKey;
      const capturedAuthorityEpoch = authorityEpochRef.current;
      const submittedNote = serializeModerationNote(note);
      setPendingDecision(decision);
      setResolutionStatus({
        message:
          decision === "keep"
            ? t("moderation.recordingKeepDecision")
            : t("moderation.recordingRemoveDecision"),
        tone: "info",
      });
      setWebRemoveConfirmation(false);

      void (async () => {
        try {
          await resolve.mutateAsync({
            circleId,
            viewerScope: viewerId,
            caseId,
            decision,
            note: submittedNote,
          });
          if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
            return;
          }

          // A scope-guarded fresh detail response, not a stale mutation completion, becomes the UI authority.
          setNote("");
          const isFreshResolvedCase = await refreshResolvedCase(
            capturedScope,
            caseId,
            capturedAuthorityEpoch,
          );
          if (!isFreshResolvedCase) return;
          setResolutionStatus({
            message:
              decision === "keep"
                ? t("moderation.keepDecisionRecorded")
                : t("moderation.removeDecisionRecorded"),
            tone: "success",
          });
        } catch (caught) {
          if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch))
            return;
          if (isModerationConflict(caught)) {
            // A competing final decision is authoritative only after fresh matching detail and
            // queue reads. Keep the author’s note: conflict itself is not an authority loss.
            try {
              await refreshResolvedCase(
                capturedScope,
                caseId,
                capturedAuthorityEpoch,
              );
            } catch {
              // The original conflict remains useful feedback if a recovery read also fails.
            }
            if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
              return;
            }
          }
          if (isConfirmedModerationAuthorityLoss(caught)) {
            latchAuthorityLoss();
            return;
          }
          const failureMessage = t(
            "moderation.weCouldntRecordThatDecisionPlease",
          );
          setResolutionStatus({ message: failureMessage, tone: "error" });
          // A recoverable error intentionally leaves the user-authored note in place.
        } finally {
          if (isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
            setPendingDecision(null);
          }
        }
      })();
    },
    [
      circleId,
      detailState.detail?.item,
      detailState.isAuthorityAvailable,
      authorityLocked,
      isCurrentCase,
      latchAuthorityLoss,
      note,
      pendingDecision,
      refreshResolvedCase,
      resolve,
      scopeKey,
      selectedCaseId,
      setNote,
      setResolutionStatus,
      setPendingDecision,
      setWebRemoveConfirmation,
      viewerId,
      authorityEpochRef,
    ],
  );
  const requestRemoval = useCallback(() => {
    const caseId = selectedCaseId;
    if (
      !caseId ||
      authorityLocked ||
      !detailState.isAuthorityAvailable ||
      !detailState.detail?.item.canResolve ||
      pendingDecision ||
      !isCurrentCase(scopeKey, caseId)
    ) {
      return;
    }

    if (Platform.OS === "web") {
      setWebRemoveConfirmation(true);
      return;
    }

    Alert.alert(
      t("moderation.removeThisMoment"),
      t("moderation.thisRecordsAFinalRemoveDecision"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("moderation.remove"),
          style: "destructive",
          onPress: () => submitResolution("remove"),
        },
      ],
    );
  }, [
    detailState.detail?.item.canResolve,
    detailState.isAuthorityAvailable,
    authorityLocked,
    isCurrentCase,
    pendingDecision,
    scopeKey,
    selectedCaseId,
    setWebRemoveConfirmation,
    submitResolution,
  ]);
  const selected = authorityLocked ? undefined : detailState.detail;
  const item = selected?.item;
  const isFinal = item?.status !== "open";
  const blockedBySelf = item?.blockedReason === "self_review";
  const controlsDisabled =
    authorityLocked ||
    !detailState.isAuthorityAvailable ||
    !item?.canResolve ||
    !!pendingDecision ||
    (webRemoveConfirmation && !authorityLocked);

  return {
    blockedBySelf,
    controlsDisabled,
    isFinal,
    item,
    requestRemoval,
    selected,
    submitResolution,
  };
}
