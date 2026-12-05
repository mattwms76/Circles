import { createContext, useContext } from "react";
import type { AuthGateState } from "@/lib/feed-ui-helpers";
import type { StatusTone } from "@/lib/status-announcement";
import type { PasswordUpdateResult } from "@/shared/email-auth-contract";

export type NativeLoginContinuation = {
  expectedActor: number;
  credentialGeneration: number;
};

export type NativeLoginCompletionResult = {
  authenticated: boolean;
  cleanup: {
    localCleanupFailed: boolean;
    remoteRevocationFailed: boolean;
  } | null;
};

export type CirclesState = {
  user: { id: number; name: string | null } | null;
  authLoading: boolean;
  authState: AuthGateState;
  requireAuth: (action?: () => void) => boolean;
  notify: (message: string, tone?: StatusTone) => void;
  refresh: () => void;
  showLogin: () => void;
  logout: () => Promise<void>;
  logoutEverywhere: () => Promise<void>;
  /** Only after an acknowledged local deletion; does not depend on the deleted session for push unregister. */
  signOutDeletedAccount?: (scope: NativeLoginContinuation) => Promise<void>;
  signOutAfterPasswordUpdate: (
    result: PasswordUpdateResult,
    flow: "reset" | "change",
  ) => Promise<void>;
  passwordResetResult: PasswordUpdateResult | null;
  clearPasswordResetResult: () => void;
  completeNativeLogin: () => Promise<boolean>;
  completeNativeLoginWithResult: (
    scope?: NativeLoginContinuation,
  ) => Promise<NativeLoginCompletionResult>;
  // True only while the web realtime stream is live (see use-circles-live);
  // false on native, which has no stream and keeps its fast poll cadence.
  realtimeStreamHealthy: boolean;
};

export const CirclesContext = createContext<CirclesState | null>(null);

export function useCircles() {
  const state = useContext(CirclesContext);
  if (!state) throw new Error("CirclesProvider missing");
  return state;
}
