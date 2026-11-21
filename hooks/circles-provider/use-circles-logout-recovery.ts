import { useMemo } from "react";
import { type ClientLogoutRecovery } from "@/lib/client-session";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesEnvironment } from "./use-circles-environment";

export function useCirclesLogoutRecovery(
  ctx: Pick<
    ReturnType<typeof useCirclesState>,
    "credentialAdmissionSnapshot" | "storedLogoutRecovery"
  > &
    Pick<ReturnType<typeof useCirclesEnvironment>, "credentialAdmissionBlocks">,
) {
  const {
    credentialAdmissionBlocks,
    credentialAdmissionSnapshot,
    storedLogoutRecovery,
  } = ctx;
  const logoutRecovery = useMemo<ClientLogoutRecovery | null>(
    () =>
      storedLogoutRecovery ??
      (credentialAdmissionBlocks
        ? {
            complete: false,
            blocksAuthenticatedContinuation: true,
            message:
              "Secure sign-out recovery is still required. Retry secure sign-out before continuing.",
            remoteStatus:
              "Remote session revocation must be retried before it can be confirmed.",
            localCredentialStatus:
              "Local credential cleanup must be rechecked during secure sign-out retry.",
            privateImageCacheStatus:
              "Private image cache cleanup must be rechecked during secure sign-out retry.",
            protectedNavigationStatus:
              "Protected navigation reset must be rechecked during secure sign-out retry.",
            credentialAdmissionStatus:
              credentialAdmissionSnapshot.persistence === "failed"
                ? "The incomplete sign-out recovery marker could not be checked or persisted."
                : "An incomplete secure sign-out recovery marker was found on this device.",
          }
        : null),
    [
      storedLogoutRecovery,
      credentialAdmissionBlocks,
      credentialAdmissionSnapshot.persistence,
    ],
  );

  return { logoutRecovery };
}
