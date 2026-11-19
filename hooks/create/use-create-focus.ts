import { useCallback, useEffect } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { batch1OperationKey } from "@/lib/batch1-mutation-feedback";
import {
  canPublishToCreateRecipient,
  canRetryCreateRecipient,
  resolveCreateRecipient,
} from "@/lib/create-layout";
import { deleteRecordedVideo } from "@/lib/recorded-video-files";
import { reduceStoryPublishLifecycle } from "../../lib/story-publish-lifecycle";
import type { useCreateBase } from "./use-create-base";
import type { useCreateLifecycle } from "./use-create-lifecycle";

export function useCreateFocus(
  ctx: Pick<
    ReturnType<typeof useCreateBase>,
    "circleId" | "circles" | "mode" | "profile" | "user"
  > &
    Pick<
      ReturnType<typeof useCreateLifecycle>,
      | "composerIdentity"
      | "focusedRef"
      | "foreground"
      | "foregroundRef"
      | "mountedRef"
      | "operationInstance"
      | "recordedDraftRef"
      | "recorderScopeRef"
      | "scopeRef"
      | "setAsset"
      | "setPublishError"
      | "setPublishLifecycle"
      | "setRecordedDraft"
      | "setRecorderScope"
    >,
) {
  const {
    circleId,
    circles,
    composerIdentity,
    focusedRef,
    foreground,
    foregroundRef,
    mode,
    mountedRef,
    operationInstance,
    profile,
    recordedDraftRef,
    recorderScopeRef,
    scopeRef,
    setAsset,
    setPublishError,
    setPublishLifecycle,
    setRecordedDraft,
    setRecorderScope,
    user,
  } = ctx;
  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      mountedRef.current = true;
      const scope = operationInstance.activate(composerIdentity);
      scopeRef.current = scope;
      return () => {
        focusedRef.current = false;
        mountedRef.current = false;
        operationInstance.deactivate(scope);
        if (scopeRef.current?.instanceId === scope?.instanceId) {
          scopeRef.current = null;
        }
        if (scope) {
          // Clear focus-only feedback, not the immutable submitted attempt or
          // a still-running preparation fence. A later focus can reconcile it.
          setPublishLifecycle((current) =>
            reduceStoryPublishLifecycle(current, { type: "blur", scope }),
          );
          setPublishError((current) =>
            current &&
            batch1OperationKey(current.scope) === batch1OperationKey(scope)
              ? null
              : current,
          );
        }
        const owned = recordedDraftRef.current;
        recordedDraftRef.current = null;
        if (owned)
          void deleteRecordedVideo(owned.localUri).catch(() => undefined);
        setRecordedDraft(null);
        setAsset((current) => (owned ? null : current));
        recorderScopeRef.current = null;
        setRecorderScope(null);
      };
    }, [
      composerIdentity,
      focusedRef,
      mountedRef,
      operationInstance,
      recordedDraftRef,
      recorderScopeRef,
      scopeRef,
      setAsset,
      setPublishError,
      setPublishLifecycle,
      setRecordedDraft,
      setRecorderScope,
    ]),
  );
  useEffect(() => {
    foregroundRef.current = foreground;
  }, [foreground, foregroundRef]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") return;
      foregroundRef.current = false;
      recorderScopeRef.current = null;
      setRecorderScope(null);
    });
    return () => subscription.remove();
  }, [foregroundRef, recorderScopeRef, setRecorderScope]);
  const visibleCircles =
    mode === "story" &&
    (!circles.isFetchedAfterMount || circles.isFetching || circles.isError)
      ? undefined
      : circles.data;
  const recipient = resolveCreateRecipient({
    circleId,
    circles: visibleCircles,
    isResolving:
      circles.isPending ||
      circles.isFetching ||
      (mode === "story" && !circles.isFetchedAfterMount && !circles.isError),
    isError: circles.isError,
  });
  const recipientAllowsPublish =
    mode === "circle" || canPublishToCreateRecipient(recipient);
  const recipientCanRetry = canRetryCreateRecipient(recipient);
  const currentProfile =
    !profile.isError && profile.data?.id === user?.id
      ? profile.data
      : undefined;

  return {
    currentProfile,
    recipient,
    recipientAllowsPublish,
    recipientCanRetry,
    visibleCircles,
  };
}
