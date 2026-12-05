import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePreventRemove } from "expo-router";
import { deleteRecordedVideo } from "@/lib/recorded-video-files";
import type { useCreateBase } from "../hooks/create/use-create-base";
import type { useCreateLifecycle } from "../hooks/create/use-create-lifecycle";
import type { useCreateGuards } from "../hooks/create/use-create-guards";
import type { useCreateMedia } from "../hooks/create/use-create-media";

/** Draft lifetime is mounted/account-owned, not an audience's operation activation. */
export function useDesignD2DraftExit(
  ctx: ReturnType<typeof useCreateBase> &
    ReturnType<typeof useCreateLifecycle> &
    ReturnType<typeof useCreateGuards> &
    ReturnType<typeof useCreateMedia>,
) {
  const [initial] = useState(() => ({
    mode: ctx.mode,
    circleId: ctx.circleId,
    category: ctx.category,
    privacy: ctx.privacy,
  }));
  const dirty = !!(
    ctx.draftText ||
    ctx.name ||
    ctx.asset ||
    ctx.recordedDraft ||
    ctx.mode !== initial.mode ||
    ctx.circleId !== initial.circleId ||
    ctx.category !== initial.category ||
    ctx.privacy !== initial.privacy
  );
  const {
    accountId,
    postAttempt,
    storyAttempt,
    publishGuard,
    recordedDraftRef,
  } = ctx;
  useEffect(() => {
    return () => {
      // Release only the mounted account's ordinary local recording. Active or
      // submitted publication still owns its media; discard cannot take it.
      if (
        postAttempt.isUnsettled() ||
        storyAttempt.isUnsettled() ||
        publishGuard.isActiveForAccount(accountId)
      )
        return;
      const owned = recordedDraftRef.current;
      recordedDraftRef.current = null;
      if (owned)
        void deleteRecordedVideo(owned.localUri).catch(() => undefined);
    };
  }, [accountId, postAttempt, storyAttempt, publishGuard, recordedDraftRef]);
  const [discardVisible, setDiscardVisible] = useState(false);
  const continuation = useRef<(() => void) | null>(null);
  const close = () => {
    if (ctx.router.canGoBack()) ctx.router.back();
    else ctx.router.replace("/");
  };
  function requestClose(next: () => void = close) {
    // Immutable/pending publication protection takes precedence over ordinary discard.
    if (ctx.draftEditingLocked()) return;
    if (!dirty || ctx.draftCompleted) {
      next();
      return;
    }
    continuation.current = next;
    setDiscardVisible(true);
  }
  function keepEditing() {
    continuation.current = null;
    setDiscardVisible(false);
  }
  function discardDraft() {
    if (ctx.draftEditingLocked()) return;
    const next = continuation.current;
    if (!next) return;
    ctx.markDraftCompleted();
    ctx.clearSelectedMedia();
    continuation.current = null;
    setDiscardVisible(false);
    next();
  }
  // This frozen Expo Router API handles native-stack/back/gesture prevention AND
  // browser beforeunload. A plain beforeRemove listener cannot reliably stop native-stack.
  const disablePrevention = usePreventRemove(
    !ctx.draftCompleted && (dirty || ctx.draftEditingLocked()),
    ({ repeat }) => requestClose(repeat),
  );
  const { disableDraftPreventionRef } = ctx;
  useLayoutEffect(() => {
    disableDraftPreventionRef.current = disablePrevention;
    return () => {
      disableDraftPreventionRef.current = () => undefined;
    };
  }, [disablePrevention, disableDraftPreventionRef]);
  return { dirty, discardVisible, requestClose, keepEditing, discardDraft };
}
