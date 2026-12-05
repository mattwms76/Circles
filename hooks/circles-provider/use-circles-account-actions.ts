import { useCallback } from "react";
import { Platform } from "react-native";
import { credentialAdmission } from "../../lib/credential-admission";

import * as Api from "@/lib/_core/api";
import * as Auth from "@/lib/_core/auth";
import { cancelAndDrainEmailAuthRequests } from "@/lib/email-auth-client";
import { clearPrivateImageCaches } from "@/lib/media-cache";
import {
  clearCapturedNativeCredentialsIfCurrent,
  completeNativeLoginTransition,
  confirmNativeLoginAfterEmailAuthDrain,
} from "@/hooks/native-login-transition";
import {
  type NativeLoginCompletionResult,
  type NativeLoginContinuation,
} from "../circles-context-core";
import type { PasswordUpdateResult } from "../../shared/email-auth-contract";
import { logoutEverywhereThenLocally } from "../../lib/email-auth-recovery";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesSession } from "./use-circles-session";
import type { useCirclesNotices } from "./use-circles-notices";
import type { useCirclesLogout } from "./use-circles-logout";
import { t } from "../../lib/i18n";

export function useCirclesAccountActions(
  ctx: Pick<
    ReturnType<typeof useCirclesState>,
    "queryClient" | "router" | "setLogin" | "utils"
  > &
    Pick<
      ReturnType<typeof useCirclesSession>,
      "currentAccountRef" | "refetchAuth" | "setPasswordResetResult"
    > &
    Pick<ReturnType<typeof useCirclesNotices>, "showNotice"> &
    Pick<ReturnType<typeof useCirclesLogout>, "runLogout">,
) {
  const {
    currentAccountRef,
    queryClient,
    refetchAuth,
    router,
    runLogout,
    setLogin,
    setPasswordResetResult,
    showNotice,
    utils,
  } = ctx;
  const logoutEverywhere = useCallback(async () => {
    const accountId = currentAccountRef.current;
    if (!accountId) throw new Error(t("shell.signInBeforeSigningOutOf"));
    // The continuation belongs to the initiating account and credential
    // generation. Polling can observe the revoked session as a guest before
    // this acknowledgement arrives; that is the expected result of revocation,
    // not a superseding account, so the durable local transition still runs.
    // Skip only when another sign-out/credential change has taken over the
    // generation or a different account is now signed in.
    const credentialGeneration = credentialAdmission.getSnapshot().generation;
    await logoutEverywhereThenLocally(
      () => utils.client.auth.logoutAll.mutate(),
      async () => {
        const observedAccount = currentAccountRef.current;
        const superseded =
          credentialAdmission.getSnapshot().generation !==
            credentialGeneration ||
          (observedAccount !== null && observedAccount !== accountId);
        if (superseded) return;
        await runLogout(true);
        showNotice(t("shell.youreSignedOutOfAllDevices"), "success");
      },
    );
  }, [runLogout, showNotice, utils, currentAccountRef]);
  const signOutAfterPasswordUpdate = useCallback(
    async (result: PasswordUpdateResult, flow: "reset" | "change") => {
      if (flow === "reset") setPasswordResetResult(result);
      await runLogout(result.sessionsRevoked);
      if (flow === "reset") {
        // The normal purge still resets protected navigation. Restore only this
        // public success page afterwards; its receipt has no email/password/token.
        router.replace("/account/reset");
      } else {
        // Resolve owned copy after logout settles: language may have changed
        // since this callback was created or while local cleanup was awaited.
        showNotice(
          `${t("auth.passwordChangedSignInWithYour")}${result.sessionsRevoked ? "" : ` ${t("auth.weCouldntEndAllExistingSessions")}`}`,
          result.sessionsRevoked ? "success" : "info",
        );
      }
    },
    [router, runLogout, showNotice, setPasswordResetResult],
  );
  const signOutDeletedAccount = useCallback(
    async (scope: NativeLoginContinuation) => {
      const account = currentAccountRef.current;
      if (
        credentialAdmission.getSnapshot().generation !==
          scope.credentialGeneration ||
        (account !== null && account !== scope.expectedActor)
      )
        throw new Error("Deletion sign-out account changed.");
      // The received deletion acknowledgement already removed application sessions.
      // Skip stale push unregister; runLogout(true) enters its durable barrier without
      // yielding, and retains truthful remote/local cleanup on web and native.
      await runLogout(true);
    },
    [currentAccountRef, runLogout],
  );
  const completeNativeLoginWithResult = useCallback(
    async (scope?: NativeLoginContinuation) => {
      const current = () =>
        !scope ||
        (credentialAdmission.isGenerationAdmitted(scope.credentialGeneration) &&
          (currentAccountRef.current === null ||
            currentAccountRef.current === scope.expectedActor));
      const result = await confirmNativeLoginAfterEmailAuthDrain({
        isCurrent: current,
        drainEmailAuthRequests: cancelAndDrainEmailAuthRequests,
        getNativeBearer: () =>
          Platform.OS === "web"
            ? Promise.resolve(null)
            : Auth.getSessionToken(),
        completeTransition: () =>
          completeNativeLoginTransition({
            isCurrent: current,
            queryClient,
            resetLoginModal: () => setLogin(false),
            // EmailAuthForm owns its exact operation's busy lifecycle; closing unmounts it.
            resetSigning: () => undefined,
            clearCachedUser: Auth.clearUserInfo,
            clearPrivateImageCaches: async () => {
              try {
                await clearPrivateImageCaches();
              } catch (error) {
                Auth.beginIncompleteLogoutCredentialAdmission();
                await Auth.getSessionTokenForIncompleteLogoutRecovery();
                throw error;
              }
            },
            invalidateAuth: () => utils.auth.me.invalidate(),
            refetchAuth,
          }),
        clearLocalCredentials: async (capturedBearer) => {
          await clearCapturedNativeCredentialsIfCurrent({
            capturedBearer,
            getCurrentBearer: Auth.getSessionToken,
            clearLocalCredentials: async () => {
              await Promise.all([
                Auth.removeSessionToken(),
                Auth.clearUserInfo(),
              ]);
            },
          });
        },
        remoteLogout: Api.logout,
      });
      if (!current()) return { authenticated: false, cleanup: null };
      if (result.cleanup?.localCleanupFailed) {
        showNotice(t("shell.thisDeviceCouldNotClearIncomplete"), "error");
      } else if (result.cleanup?.remoteRevocationFailed) {
        showNotice(t("shell.thisDeviceWasClearedButSecure"), "error");
      } else if (!result.authenticatedUser) {
        showNotice(t("shell.weCouldntConfirmSignInPlease"), "error");
      }
      const completion: NativeLoginCompletionResult = {
        authenticated:
          result.authenticatedUser !== null &&
          (!scope || result.authenticatedUser.id === scope.expectedActor),
        cleanup: result.cleanup,
      };
      return completion;
    },
    [queryClient, refetchAuth, showNotice, utils, setLogin, currentAccountRef],
  );
  const completeNativeLogin = useCallback(
    async () => (await completeNativeLoginWithResult()).authenticated,
    [completeNativeLoginWithResult],
  );
  const connectExistingCirclesAccount = useCallback(() => {
    router.push("/account/email");
  }, [router]);

  return {
    completeNativeLogin,
    completeNativeLoginWithResult,
    signOutDeletedAccount,
    connectExistingCirclesAccount,
    logoutEverywhere,
    signOutAfterPasswordUpdate,
  };
}
