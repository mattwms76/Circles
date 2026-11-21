import { useCallback } from "react";
import { resolveProtectedActionRequest } from "../../lib/auth-protected-action";
import type { useCirclesState } from "./use-circles-state";
import type { useCirclesLogoutRecovery } from "./use-circles-logout-recovery";
import type { useCirclesSession } from "./use-circles-session";
import type { useCirclesNotices } from "./use-circles-notices";

export function useCirclesAuthGate(
  ctx: Pick<ReturnType<typeof useCirclesState>, "setLogin"> &
    Pick<ReturnType<typeof useCirclesLogoutRecovery>, "logoutRecovery"> &
    Pick<
      ReturnType<typeof useCirclesSession>,
      "authState" | "logoutBlocksAuthenticatedContinuation"
    > &
    Pick<ReturnType<typeof useCirclesNotices>, "showNotice">,
) {
  const {
    authState,
    logoutBlocksAuthenticatedContinuation,
    logoutRecovery,
    setLogin,
    showNotice,
  } = ctx;
  const requireAuth = useCallback(
    (action?: () => void) => {
      if (logoutBlocksAuthenticatedContinuation) {
        showNotice(
          logoutRecovery?.message ?? "Secure sign-out is still in progress.",
          "error",
        );
        return false;
      }
      const resolution = resolveProtectedActionRequest(authState);
      if (resolution.kind === "run") {
        action?.();
        return true;
      }
      if (resolution.kind === "checking" || resolution.kind === "authError") {
        showNotice(
          resolution.message,
          resolution.kind === "checking" ? "info" : "error",
        );
        return false;
      }
      setLogin(true);
      return false;
    },
    [
      authState,
      logoutBlocksAuthenticatedContinuation,
      logoutRecovery,
      showNotice,
      setLogin,
    ],
  );
  const showLogin = () => {
    if (logoutBlocksAuthenticatedContinuation) {
      showNotice(
        logoutRecovery?.message ?? "Secure sign-out is still in progress.",
        "error",
      );
      return;
    }
    if (authState === "error") {
      showNotice(
        "We couldn’t confirm your sign-in. Check your connection and try again.",
        "error",
      );
      return;
    }
    setLogin(true);
  };

  return { requireAuth, showLogin };
}
