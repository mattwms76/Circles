import { useCallback } from "react";
import { type ModerationFilter } from "@/shared/moderation";
import { boundModerationNote } from "@/lib/moderation-ui";
import type { useModerationBase } from "./use-moderation-base";
import type { useModerationData } from "./use-moderation-data";
import type { useModerationAuthority } from "./use-moderation-authority";

export function useModerationNavigation(
  ctx: Pick<
    ReturnType<typeof useModerationBase>,
    | "pendingDecision"
    | "selectedCaseId"
    | "selectedCaseRef"
    | "setFilter"
    | "setNote"
    | "setResolutionStatus"
    | "setSelectedCaseId"
    | "setWebRemoveConfirmation"
  > &
    Pick<
      ReturnType<typeof useModerationData>,
      "detail" | "queue" | "queueState"
    > &
    Pick<ReturnType<typeof useModerationAuthority>, "authorityLocked">,
) {
  const {
    authorityLocked,
    detail,
    pendingDecision,
    queue,
    queueState,
    selectedCaseId,
    selectedCaseRef,
    setFilter,
    setNote,
    setResolutionStatus,
    setSelectedCaseId,
    setWebRemoveConfirmation,
  } = ctx;
  const selectFilter = useCallback(
    (nextFilter: ModerationFilter) => {
      if (authorityLocked || pendingDecision) return;
      selectedCaseRef.current = null;
      setFilter(nextFilter);
      setSelectedCaseId(null);
      setNote("");
      setResolutionStatus(null);
      setWebRemoveConfirmation(false);
    },
    [
      authorityLocked,
      pendingDecision,
      setFilter,
      setSelectedCaseId,
      setNote,
      setResolutionStatus,
      setWebRemoveConfirmation,
      selectedCaseRef,
    ],
  );
  const selectCase = useCallback(
    (caseId: number) => {
      if (
        authorityLocked ||
        !queueState.isAuthorityAvailable ||
        pendingDecision
      ) {
        return;
      }
      selectedCaseRef.current = caseId;
      setSelectedCaseId(caseId);
      setNote("");
      setResolutionStatus(null);
      setWebRemoveConfirmation(false);
    },
    [
      authorityLocked,
      pendingDecision,
      queueState.isAuthorityAvailable,
      setSelectedCaseId,
      setNote,
      setResolutionStatus,
      setWebRemoveConfirmation,
      selectedCaseRef,
    ],
  );
  const closeDetail = useCallback(() => {
    if (pendingDecision) return;
    selectedCaseRef.current = null;
    setSelectedCaseId(null);
    setNote("");
    setResolutionStatus(null);
    setWebRemoveConfirmation(false);
  }, [
    pendingDecision,
    setSelectedCaseId,
    setNote,
    setResolutionStatus,
    setWebRemoveConfirmation,
    selectedCaseRef,
  ]);
  const updateNote = useCallback(
    (value: string) => {
      if (authorityLocked) return;
      setNote(boundModerationNote(value));
      setResolutionStatus(null);
    },
    [authorityLocked, setNote, setResolutionStatus],
  );
  const refreshCurrentAuthority = useCallback(async () => {
    await queue.refetch();
    if (selectedCaseId !== null) await detail.refetch();
  }, [detail, queue, selectedCaseId]);

  return {
    closeDetail,
    refreshCurrentAuthority,
    selectCase,
    selectFilter,
    updateNote,
  };
}
