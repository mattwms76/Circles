import { useMemo } from "react";
import { type ClientLogoutRecovery } from "@/lib/client-session";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesEnvironment } from "./use-circles-environment";
import { t } from "../../lib/i18n";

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
            message: t("auth.secureSignOutRecoveryIsStill"),
            remoteStatus: t("auth.remoteSessionRevocationMustBeRetried"),
            localCredentialStatus: t(
              "auth.localCredentialCleanupMustBeRechecked",
            ),
            privateImageCacheStatus: t("auth.privateImageCacheCleanupMustBe"),
            protectedNavigationStatus: t(
              "auth.protectedNavigationResetMustBeRechecked",
            ),
            credentialAdmissionStatus:
              credentialAdmissionSnapshot.persistence === "failed"
                ? t("auth.theIncompleteSignOutRecoveryMarker")
                : t("auth.anIncompleteSecureSignOutRecovery"),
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
