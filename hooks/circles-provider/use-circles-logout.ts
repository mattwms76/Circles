import { useCallback } from "react";
import { Platform } from "react-native";
import * as Api from "@/lib/_core/api";
import * as Auth from "@/lib/_core/auth";
import {
  clientLogoutOutcomeFromError,
  describeClientLogoutOutcome,
  logoutAndPurgeClientSession,
  type ClientLogoutRecovery,
} from "@/lib/client-session";
import { cancelAndDrainEmailAuthRequests } from "@/lib/email-auth-client";
import { clearPrivateImageCaches } from "@/lib/media-cache";
import { logoutNativeSessionAfterEmailAuthDrain } from "@/hooks/native-login-transition";
import { unregisterForPushNotifications } from "../../lib/push-registration";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesSession } from "./use-circles-session";
import type { useCirclesNotices } from "./use-circles-notices";
import type { useCirclesLive } from "./use-circles-live";
import { invalidateTextOutboxes } from "../../lib/text-outbox";
import { t } from "../../lib/i18n";

export function useCirclesLogout(
  ctx: Pick<
    ReturnType<typeof useCirclesState>,
    | "queryClient"
    | "resetProtectedNavigation"
    | "setLogin"
    | "setLogoutPending"
    | "setLogoutRecovery"
    | "utils"
  > &
    Pick<ReturnType<typeof useCirclesSession>, "refetchAuth"> &
    Pick<ReturnType<typeof useCirclesNotices>, "showNotice"> &
    Pick<ReturnType<typeof useCirclesLive>, "forgetPushRegistration">,
) {
  const {
    forgetPushRegistration,
    queryClient,
    refetchAuth,
    resetProtectedNavigation,
    setLogin,
    setLogoutPending,
    setLogoutRecovery,
    showNotice,
    utils,
  } = ctx;
  const refresh = useCallback(() => {
    void refetchAuth();
  }, [refetchAuth]);
  const runLogout = useCallback(
    async (serverAlreadyRevoked = false) => {
      void invalidateTextOutboxes(); // Synchronously stop queue replay before any logout await.
      // This is intentionally the first logout operation. It synchronously
      // closes headers, browser cookies, and protected-media bearer admission
      // before React pending state or email/OAuth draining can yield.
      // Stop push alerts for this account on this phone while the session is still valid;
      // afterwards the server could no longer tell whose token it is. Best effort and
      // time-boxed: a failure here must never trap the person in a signed-in state.
      if (!serverAlreadyRevoked) {
        await unregisterForPushNotifications((input) =>
          utils.client.push.unregister.mutate(input),
        );
      }
      forgetPushRegistration();
      const credentialAdmissionAttempt =
        Auth.beginIncompleteLogoutCredentialAdmission();
      setLogin(false);
      setLogoutPending(true);
      try {
        // Native can retain a credential-free durable receipt for the already
        // confirmed revocation. Web still performs exact logout to clear HttpOnly
        // cookies: reset completion alone does not promise cookie removal.
        if (serverAlreadyRevoked && Platform.OS !== "web") {
          await credentialAdmissionAttempt.confirmPersisted();
          await Auth.confirmIncompleteLogoutRemoteRevocation();
        }
        await logoutNativeSessionAfterEmailAuthDrain({
          drainEmailAuthRequests: cancelAndDrainEmailAuthRequests,
          // The helper runs only after the serialized drain and is recovery-only:
          // normal Auth.getSessionToken remains denied by the global barrier.
          getNativeBearer: Auth.getSessionTokenForIncompleteLogoutRecovery,
          logoutAndPurge: async (nativeBearer) => {
            // Api.logout receives this post-drain captured value rather than
            // rereading local storage after purge has begun. Its cookie request
            // remains the deliberate web revocation operation.
            await logoutAndPurgeClientSession(
              async () => {
                if (!Auth.isIncompleteLogoutRemoteRevocationConfirmed()) {
                  await Api.logout(nativeBearer);
                  // Retain only a protected receipt after a received success; a
                  // lost acknowledgement keeps its proof for idempotent retry.
                  await Auth.confirmIncompleteLogoutRemoteRevocation();
                }
              },
              queryClient,
              {
                clearLocalCredentials: Auth.clearLocalSessionCredentials,
                clearPrivateImageCaches,
                resetProtectedNavigation,
              },
              {
                confirmPersisted: credentialAdmissionAttempt.confirmPersisted,
                clearAfterConfirmedLogout: () =>
                  Auth.clearCredentialAdmissionAfterConfirmedLogout(
                    credentialAdmissionAttempt,
                  ),
              },
            );
            setLogoutRecovery(null);
          },
        });
      } catch (error) {
        const outcome = clientLogoutOutcomeFromError(error);
        const recovery: ClientLogoutRecovery = outcome
          ? describeClientLogoutOutcome(outcome)
          : {
              complete: false,
              blocksAuthenticatedContinuation: true,
              message: t("auth.secureSignOutStoppedBeforeCleanup"),
              remoteStatus: t("auth.remoteSessionRevocationCouldNotBe"),
              localCredentialStatus: t("auth.localCredentialCleanupCouldNotBe"),
              privateImageCacheStatus: t(
                "auth.privateImageCacheCleanupCouldNot",
              ),
              protectedNavigationStatus: t(
                "auth.protectedNavigationResetCouldNotBe",
              ),
              credentialAdmissionStatus: t(
                "auth.credentialAdmissionRemainsClosedUntilSecure",
              ),
            };
        setLogoutRecovery(recovery);
        showNotice(recovery.message, "error");
        throw error;
      } finally {
        setLogoutPending(false);
      }
    },
    [
      queryClient,
      resetProtectedNavigation,
      showNotice,
      utils,
      forgetPushRegistration,
      setLogin,
      setLogoutPending,
      setLogoutRecovery,
    ],
  );
  const logout = useCallback(() => runLogout(), [runLogout]);

  return { logout, refresh, runLogout };
}
