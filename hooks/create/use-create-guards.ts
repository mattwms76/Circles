import { trpc } from "@/lib/trpc";
import {
  batch1OperationKey,
  type Batch1OperationScope,
} from "@/lib/batch1-mutation-feedback";
import {
  platformCreationIssue,
  platformUploadLimitMb,
} from "@/lib/platform-feature-ui";
import { storyPublicationIssue } from "../../lib/story-publish-attempt";
import type { useCreateBase } from "./use-create-base";
import type { useCreateLifecycle } from "./use-create-lifecycle";

export function useCreateGuards(
  ctx: Pick<
    ReturnType<typeof useCreateBase>,
    | "authenticated"
    | "mode"
    | "platformStatus"
    | "publicationStatus"
    | "setCategory"
    | "setDraftText"
    | "setName"
    | "setPrivacy"
    | "setTextEdited"
    | "storiesStatus"
  > &
    Pick<
      ReturnType<typeof useCreateLifecycle>,
      | "accountId"
      | "asset"
      | "focusedRef"
      | "foregroundRef"
      | "mountedRef"
      | "operationInstance"
      | "postAttempt"
      | "publishGuard"
      | "recorderScopeRef"
      | "scopeRef"
      | "setRecorderScope"
      | "storyAttempt"
    >,
) {
  const {
    accountId,
    asset,
    authenticated,
    focusedRef,
    foregroundRef,
    mode,
    mountedRef,
    operationInstance,
    platformStatus,
    postAttempt,
    publicationStatus,
    publishGuard,
    recorderScopeRef,
    scopeRef,
    setCategory,
    setDraftText,
    setName,
    setPrivacy,
    setRecorderScope,
    setTextEdited,
    storiesStatus,
    storyAttempt,
  } = ctx;
  function setText(value: string) {
    if (!canEditDraft()) return;
    setTextEdited(true);
    setDraftText(value);
  }
  const utils = trpc.useUtils();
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

  return {
    canEditDraft,
    changeCategory,
    changeName,
    changePrivacy,
    closeRecorder,
    creationIssue,
    draftEditingLocked,
    maxUploadMb,
    publicationIssue,
    publishScopeIsCurrent,
    recorderScopeMatches,
    setText,
    storyIssue,
    utils,
    visiblePlatformStatus,
  };
}
