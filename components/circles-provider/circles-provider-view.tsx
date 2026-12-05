import React from "react";
import { AccountDeletionContinuationProvider } from "../account-deletion-continuation";
import { GoogleCallbackContinuationProvider } from "../google-callback-coordinator";
import { actorBoundaryKey } from "../../lib/actor-boundary";
import { TextOutboxProvider } from "../../hooks/text-outbox-context";
import { CirclesContext as Context } from "../../hooks/circles-context-core";
import type { CirclesProviderModel } from "../../hooks/circles-provider/use-circles-provider";
import { CirclesNoticeOverlay } from "./circles-notice-overlay";
import { SecureSignOutRecoveryModal } from "./secure-sign-out-recovery-modal";
import { CirclesLoginModal } from "./circles-login-modal";

export function CirclesProviderView({
  actorBoundaryActor,
  actorResetRequired,
  auth,
  authState,
  callbackOwnsRecovery,
  children,
  completeNativeLogin,
  completeNativeLoginWithResult,
  connectExistingCirclesAccount,
  insets,
  loginVisible,
  logout,
  logoutBlocksAuthenticatedContinuation,
  logoutEverywhere,
  signOutDeletedAccount,
  logoutPending,
  logoutRecovery,
  notice,
  noticeBottom,
  passwordResetResult,
  realtimeStreamHealthy,
  refresh,
  requireAuth,
  setLogin,
  setPasswordResetResult,
  showLogin,
  showNotice,
  signOutAfterPasswordUpdate,
  visibleUser,
}: Pick<
  CirclesProviderModel,
  | "actorBoundaryActor"
  | "actorResetRequired"
  | "auth"
  | "authState"
  | "callbackOwnsRecovery"
  | "children"
  | "completeNativeLogin"
  | "completeNativeLoginWithResult"
  | "connectExistingCirclesAccount"
  | "insets"
  | "loginVisible"
  | "logout"
  | "logoutBlocksAuthenticatedContinuation"
  | "logoutEverywhere"
  | "signOutDeletedAccount"
  | "logoutPending"
  | "logoutRecovery"
  | "notice"
  | "noticeBottom"
  | "passwordResetResult"
  | "realtimeStreamHealthy"
  | "refresh"
  | "requireAuth"
  | "realtimeStreamHealthy"
  | "setLogin"
  | "setPasswordResetResult"
  | "showLogin"
  | "showNotice"
  | "signOutAfterPasswordUpdate"
  | "visibleUser"
>) {
  return (
    <Context.Provider
      value={{
        user: visibleUser,
        authLoading: logoutBlocksAuthenticatedContinuation
          ? false
          : auth.isLoading,
        authState,
        requireAuth,
        realtimeStreamHealthy,
        notify: showNotice,
        refresh,
        showLogin,
        logout,
        logoutEverywhere,
        signOutDeletedAccount,
        signOutAfterPasswordUpdate,
        passwordResetResult,
        clearPasswordResetResult: () => setPasswordResetResult(null),
        completeNativeLogin,
        completeNativeLoginWithResult,
      }}
    >
      <AccountDeletionContinuationProvider>
        <GoogleCallbackContinuationProvider>
          {actorResetRequired ? null : (
            <React.Fragment key={actorBoundaryKey(actorBoundaryActor)}>
              <TextOutboxProvider>{children}</TextOutboxProvider>
            </React.Fragment>
          )}
        </GoogleCallbackContinuationProvider>
      </AccountDeletionContinuationProvider>
      <CirclesNoticeOverlay
        callbackOwnsRecovery={callbackOwnsRecovery}
        notice={notice}
        noticeBottom={noticeBottom}
      />
      <SecureSignOutRecoveryModal
        insets={insets}
        logout={logout}
        logoutPending={logoutPending}
        logoutRecovery={logoutRecovery}
      />
      <CirclesLoginModal
        completeNativeLogin={completeNativeLogin}
        connectExistingCirclesAccount={connectExistingCirclesAccount}
        insets={insets}
        loginVisible={loginVisible}
        setLogin={setLogin}
      />
    </Context.Provider>
  );
}
