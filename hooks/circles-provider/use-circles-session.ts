import { useLayoutEffect, useRef, useState } from "react";
import { resolveAuthGateState } from "@/lib/feed-ui-helpers";
import {
  actorBoundaryResetRequired,
  observedActorForAuth,
  type ObservedActor,
} from "../../lib/actor-boundary";
import type { PasswordUpdateResult } from "../../shared/email-auth-contract";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesEnvironment } from "./use-circles-environment";
import type { useCirclesLogoutRecovery } from "./use-circles-logout-recovery";

export function useCirclesSession(
  ctx: Pick<
    ReturnType<typeof useCirclesState>,
    "auth" | "login" | "logoutPending"
  > &
    Pick<
      ReturnType<typeof useCirclesEnvironment>,
      "credentialAdmissionBlocks"
    > &
    Pick<ReturnType<typeof useCirclesLogoutRecovery>, "logoutRecovery">,
) {
  const {
    auth,
    credentialAdmissionBlocks,
    login,
    logoutPending,
    logoutRecovery,
  } = ctx;
  const resolvedAuthState = resolveAuthGateState({
    isLoading: auth.isLoading,
    isError: auth.isError,
    hasUser: !!auth.data,
  });
  const logoutBlocksAuthenticatedContinuation =
    logoutPending ||
    credentialAdmissionBlocks ||
    logoutRecovery?.blocksAuthenticatedContinuation === true;
  const authState = logoutBlocksAuthenticatedContinuation
    ? "guest"
    : resolvedAuthState;
  const visibleUser = logoutBlocksAuthenticatedContinuation
    ? null
    : (auth.data ?? null);
  const observedActor = observedActorForAuth(authState, visibleUser);
  const [admittedActor, setAdmittedActor] = useState<ObservedActor>(undefined);
  const [passwordResetResult, setPasswordResetResult] =
    useState<PasswordUpdateResult | null>(null);
  const currentAccountRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    currentAccountRef.current =
      authState === "authenticated" ? (visibleUser?.id ?? null) : null;
  }, [authState, visibleUser?.id]);
  const actorResetRequired = actorBoundaryResetRequired(
    admittedActor,
    observedActor,
  );
  const actorBoundaryActor =
    observedActor === undefined ? admittedActor : observedActor;
  const loginVisible =
    login && authState === "guest" && !logoutBlocksAuthenticatedContinuation;
  const refetchAuth = auth.refetch;

  return {
    actorBoundaryActor,
    actorResetRequired,
    admittedActor,
    authState,
    currentAccountRef,
    loginVisible,
    logoutBlocksAuthenticatedContinuation,
    observedActor,
    passwordResetResult,
    refetchAuth,
    setAdmittedActor,
    setPasswordResetResult,
    visibleUser,
  };
}
