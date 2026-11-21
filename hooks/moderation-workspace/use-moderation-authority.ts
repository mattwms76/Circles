import { useCallback, useEffect } from "react";
import {
  isConfirmedModerationAuthorityLoss,
  isCurrentModerationScope,
} from "@/lib/moderation-ui";
import {
  canReleaseModerationAuthorityLatch,
  createModerationAuthorityLatch,
} from "@/lib/moderation-authority";
import type { useModerationBase } from "./use-moderation-base";
import type { useModerationData } from "./use-moderation-data";

export function useModerationAuthority(
  ctx: Pick<
    ReturnType<typeof useModerationBase>,
    | "authorityEpochRef"
    | "authorityLatch"
    | "authorityLatchRef"
    | "mounted"
    | "mountedScope"
    | "scopeKey"
    | "selectedCaseId"
    | "selectedCaseRef"
    | "setAuthorityLatch"
    | "setNote"
    | "setPendingDecision"
    | "setResolutionStatus"
    | "setWebRemoveConfirmation"
  > &
    Pick<
      ReturnType<typeof useModerationData>,
      "detail" | "detailState" | "queue" | "queueState"
    >,
) {
  const {
    authorityEpochRef,
    authorityLatch,
    authorityLatchRef,
    detail,
    detailState,
    mounted,
    mountedScope,
    queue,
    queueState,
    scopeKey,
    selectedCaseId,
    selectedCaseRef,
    setAuthorityLatch,
    setNote,
    setPendingDecision,
    setResolutionStatus,
    setWebRemoveConfirmation,
  } = ctx;
  const queryAuthorityLoss =
    isConfirmedModerationAuthorityLoss(queue.error) ||
    (selectedCaseId !== null &&
      isConfirmedModerationAuthorityLoss(detail.error));
  const scopedAuthorityLatch =
    authorityLatch?.scopeKey === scopeKey ? authorityLatch : null;
  const authorityLatchCanRelease =
    !queryAuthorityLoss &&
    canReleaseModerationAuthorityLatch({
      latch: scopedAuthorityLatch,
      scopeKey,
      listAuthorityAvailable: queueState.isAuthorityAvailable,
      listDataUpdatedAt: queue.dataUpdatedAt,
      detailAuthorityAvailable: detailState.isAuthorityAvailable,
      detailDataUpdatedAt: detail.dataUpdatedAt,
    });
  const activeAuthorityLatch = authorityLatchCanRelease
    ? null
    : scopedAuthorityLatch;
  // A newly received explicit denial blocks actions in this render; the effect below
  // persists it before an older cached query result can regain authority.
  const authorityLocked = queryAuthorityLoss || activeAuthorityLatch !== null;
  const latchAuthorityLoss = useCallback(() => {
    if (authorityLatchRef.current?.scopeKey === scopeKey) return;

    const nextLatch = createModerationAuthorityLatch({
      scopeKey,
      listDataUpdatedAt: queue.dataUpdatedAt,
      detailDataUpdatedAt: detail.dataUpdatedAt,
      requiresDetail: selectedCaseId !== null,
    });
    authorityEpochRef.current += 1;
    authorityLatchRef.current = nextLatch;
    setAuthorityLatch(nextLatch);
    setNote("");
    setResolutionStatus(null);
    setPendingDecision(null);
    setWebRemoveConfirmation(false);
  }, [
    detail.dataUpdatedAt,
    queue.dataUpdatedAt,
    scopeKey,
    selectedCaseId,
    setAuthorityLatch,
    setNote,
    setResolutionStatus,
    setPendingDecision,
    setWebRemoveConfirmation,
    authorityEpochRef,
    authorityLatchRef,
  ]);
  useEffect(() => {
    // Strict Mode setup must restore this after its development cleanup cycle.
    mounted.current = true;
    mountedScope.current = scopeKey;
    return () => {
      mounted.current = false;
    };
  }, [scopeKey, mounted, mountedScope]);
  useEffect(() => {
    if (authorityLatchRef.current?.scopeKey === scopeKey) return;
    authorityLatchRef.current = null;
  }, [scopeKey, authorityLatchRef]);
  useEffect(() => {
    if (queryAuthorityLoss) latchAuthorityLoss();
  }, [latchAuthorityLoss, queryAuthorityLoss]);
  useEffect(() => {
    if (authorityLatchCanRelease) {
      authorityLatchRef.current = null;
    }
  }, [authorityLatchCanRelease, authorityLatchRef]);
  const isCurrentCase = useCallback(
    (
      capturedScope: string,
      caseId: number,
      capturedAuthorityEpoch = authorityEpochRef.current,
    ) => {
      return (
        capturedAuthorityEpoch === authorityEpochRef.current &&
        isCurrentModerationScope(
          capturedScope,
          mountedScope.current,
          mounted.current,
        ) &&
        selectedCaseRef.current === caseId
      );
    },
    [authorityEpochRef, mounted, mountedScope, selectedCaseRef],
  );

  return { authorityLocked, isCurrentCase, latchAuthorityLoss };
}
