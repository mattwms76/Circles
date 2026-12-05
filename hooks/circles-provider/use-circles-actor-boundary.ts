import { useEffect, useLayoutEffect } from "react";
import { attachOfflineQueryCache } from "../../lib/offline-query-cache";
import { credentialAdmission } from "../../lib/credential-admission";
import * as Auth from "@/lib/_core/auth";
import { clearPrivateImageCaches } from "@/lib/media-cache";
import { admitActorAfterPrivateCacheCleanup } from "../../lib/session-cache-admission";
import {
  resetActorScopedClientState,
  resetActorStateDuringGoogleCallback,
} from "../../lib/actor-boundary";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesSession } from "./use-circles-session";
import type { useCirclesNotices } from "./use-circles-notices";
import { t } from "../../lib/i18n";

export function useCirclesActorBoundary(
  ctx: Pick<
    ReturnType<typeof useCirclesState>,
    | "credentialAdmissionSnapshot"
    | "queryClient"
    | "setLogin"
    | "setNotice"
    | "pathname"
  > &
    Pick<
      ReturnType<typeof useCirclesSession>,
      | "actorResetRequired"
      | "admittedActor"
      | "observedActor"
      | "setAdmittedActor"
    > &
    Pick<ReturnType<typeof useCirclesNotices>, "showNotice">,
) {
  const {
    actorResetRequired,
    admittedActor,
    credentialAdmissionSnapshot,
    observedActor,
    queryClient,
    pathname,
    setAdmittedActor,
    setLogin,
    setNotice,
    showNotice,
  } = ctx;
  useLayoutEffect(() => {
    if (observedActor === undefined) return;
    const resetActorState = () =>
      pathname === "/oauth/google"
        ? resetActorStateDuringGoogleCallback(queryClient)
        : resetActorScopedClientState(queryClient);
    let disposed = false;
    const cleanupAdmission = credentialAdmission.getSnapshot();
    const ownsCleanup = () => {
      const current = credentialAdmission.getSnapshot();
      return (
        !disposed &&
        current.generation === cleanupAdmission.generation &&
        current.admitted === cleanupAdmission.admitted
      );
    };
    const admitObservedActor = () => {
      if (!ownsCleanup()) return;
      if (actorResetRequired) {
        setLogin(false);
        setNotice(null);
      }
      setAdmittedActor(observedActor);
    };

    if (admittedActor === undefined) {
      // Deferring admission avoids a cascading render from the effect while
      // preserving the initial auth gate's existing render behavior.
      void Promise.resolve().then(admitObservedActor);
      return () => {
        disposed = true;
      };
    }
    if (!actorResetRequired) return;

    if (observedActor === null && !cleanupAdmission.admitted) {
      // Logout already owns the truthful cache/navigation fence and its proof.
      // Detach actor state now, but do not launch a redundant cache clear whose
      // late failure could outlive deletion of the confirmed logout receipt.
      void resetActorState().then(admitObservedActor);
      return () => {
        disposed = true;
      };
    }

    // Do not clear auth.me: it is the confirmed authority that detected this
    // replacement. All other query/mutation state is detached before a keyed
    // descendant subtree can observe the next actor.
    void admitActorAfterPrivateCacheCleanup({
      resetActorState,
      clearPrivateImageCaches,
      isCurrent: ownsCleanup,
      admit: admitObservedActor,
    }).catch(() => {
      if (!ownsCleanup()) return;
      // Recovery, not replacement admission, owns a failed private-cache fence.
      if (credentialAdmission.getSnapshot().admitted) {
        Auth.beginIncompleteLogoutCredentialAdmission();
      }
      showNotice(t("shell.privateImageCleanupFailedRetrySecure"), "error");
    });
    return () => {
      disposed = true;
    };
  }, [
    actorResetRequired,
    admittedActor,
    observedActor,
    queryClient,
    pathname,
    showNotice,
    credentialAdmissionSnapshot.generation,
    credentialAdmissionSnapshot.admitted,
    setAdmittedActor,
    setLogin,
    setNotice,
  ]);

  useEffect(() => {
    if (typeof admittedActor !== "number") return;
    return attachOfflineQueryCache(queryClient, admittedActor);
  }, [admittedActor, queryClient]);

  return {};
}
