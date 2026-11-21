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
import { type NativeLoginCompletionResult } from "../circles-context-core";
import type { PasswordUpdateResult } from "../../shared/email-auth-contract";
import {
  logoutEverywhereThenLocally,
  PASSWORD_CHANGE_SUCCESS_MESSAGE,
  SESSIONS_NOT_REVOKED_WARNING,
} from "../../lib/email-auth-recovery";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesSession } from "./use-circles-session";
import type { useCirclesNotices } from "./use-circles-notices";
import type { useCirclesLogout } from "./use-circles-logout";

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
    if (!accountId)
      throw new Error("Sign in before signing out of all devices.");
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
        showNotice(
          "You’re signed out of all devices. Sign in again to continue.",
          "success",
        );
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
        showNotice(
          `${PASSWORD_CHANGE_SUCCESS_MESSAGE}${result.sessionsRevoked ? "" : ` ${SESSIONS_NOT_REVOKED_WARNING}`}`,
          result.sessionsRevoked ? "success" : "info",
        );
      }
    },
    [router, runLogout, showNotice, setPasswordResetResult],
  );
  const completeNativeLoginWithResult = useCallback(async () => {
    const result = await confirmNativeLoginAfterEmailAuthDrain({
      drainEmailAuthRequests: cancelAndDrainEmailAuthRequests,
      getNativeBearer: () =>
        Platform.OS === "web" ? Promise.resolve(null) : Auth.getSessionToken(),
      completeTransition: () =>
        completeNativeLoginTransition({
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
    if (result.cleanup?.localCleanupFailed) {
      showNotice(
        "This device could not clear incomplete sign-in. Close and reopen Circles before retrying.",
        "error",
      );
    } else if (result.cleanup?.remoteRevocationFailed) {
      showNotice(
        "This device was cleared, but secure sign-out could not be confirmed. Please retry shortly.",
        "error",
      );
    } else if (!result.authenticatedUser) {
      showNotice("We couldn’t confirm sign-in. Please try again.", "error");
    }
    const completion: NativeLoginCompletionResult = {
      authenticated: result.authenticatedUser !== null,
      cleanup: result.cleanup,
    };
    return completion;
  }, [queryClient, refetchAuth, showNotice, utils, setLogin]);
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
    connectExistingCirclesAccount,
    logoutEverywhere,
    signOutAfterPasswordUpdate,
  };
}
