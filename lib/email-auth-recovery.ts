import {
  EMAIL_AUTH_MAX_EMAIL_LENGTH,
  EMAIL_AUTH_MAX_PASSWORD_LENGTH,
  EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH,
  EMAIL_AUTH_MIN_PASSWORD_LENGTH,
  EMAIL_AUTH_RESEND_COOLDOWN_MS,
  type AccountSecurityStatus,
  type EmailAuthFailureCode,
  type LogoutAllResult,
} from "../shared/email-auth-contract";

export const PASSWORD_RESET_REQUEST_MESSAGE =
  "If an account exists for that email, we've sent a link to reset your password.";
export const CONFIRMATION_REQUEST_MESSAGE =
  "If confirmation is needed for that email, we've sent a confirmation link.";
export const PASSWORD_RESET_SUCCESS_MESSAGE =
  "Password updated. Sign in with your new password.";
export const PASSWORD_CHANGE_SUCCESS_MESSAGE =
  "Password changed. Sign in with your new password.";
export const SESSIONS_NOT_REVOKED_WARNING =
  'We couldn’t end all existing sessions. Sign in and use "Sign out of all devices" in Account & security.';

/** This exhaustive map contains only owned copy, never provider descriptions. */
export const EMAIL_AUTH_FAILURE_MESSAGES: Record<EmailAuthFailureCode, string> =
  {
    INVALID_CREDENTIALS:
      "Email or current password is incorrect. Please try again.",
    INVALID_EMAIL: "Enter a valid email address.",
    EMAIL_NOT_CONFIRMED:
      "Confirm your email before signing in. You can request a new confirmation link below.",
    REQUEST_NOT_ACCEPTED:
      "This request could not be accepted. Please try again.",
    RATE_LIMITED: "Too many attempts. Please wait and try again later.",
    LINK_REQUIRED:
      "This verified email must be connected to your existing Circles account. Open Account & security → Connect email sign-in.",
    UNAVAILABLE:
      "Email authentication is unavailable right now. Please try again later.",
    WEAK_PASSWORD: "Choose a stronger password with at least 8 characters.",
    SAME_PASSWORD: "Choose a password different from your current password.",
    NOT_AUTHENTICATED: "Sign in again before changing your account security.",
    REGISTRATION_CLOSED:
      "New account registration is closed right now. Existing accounts can still sign in.",
    RESET_LINK_INVALID:
      "This reset link is invalid or has expired. Request a new link below.",
    EMAIL_NOT_LINKED:
      "Email sign-in is not linked to this Circles account. Connect email sign-in first.",
  };

export function isEmailAuthFailureCode(
  value: unknown,
): value is EmailAuthFailureCode {
  return (
    typeof value === "string" &&
    Object.hasOwn(EMAIL_AUTH_FAILURE_MESSAGES, value)
  );
}

export function emailDeliveryInputError(email: string): string | null {
  const trimmed = email.trim();
  return !trimmed ||
    trimmed.length > EMAIL_AUTH_MAX_EMAIL_LENGTH ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
    ? "Enter a valid email address."
    : null;
}

export function newPasswordInputError(
  password: string,
  confirmation: string,
): string | null {
  if (password.length < EMAIL_AUTH_MIN_PASSWORD_LENGTH)
    return `Use at least ${EMAIL_AUTH_MIN_PASSWORD_LENGTH} characters for your password.`;
  if (password.length > EMAIL_AUTH_MAX_PASSWORD_LENGTH)
    return "Your password is too long.";
  if (password !== confirmation) return "Your passwords don’t match.";
  return null;
}

export function emailResendSecondsRemaining(
  lastRequestedAt: number | null,
  now: number,
): number {
  if (lastRequestedAt === null) return 0;
  return Math.max(
    0,
    Math.ceil((lastRequestedAt + EMAIL_AUTH_RESEND_COOLDOWN_MS - now) / 1000),
  );
}

export type EmailLinkFragment = {
  accessToken: string | null;
  type: string | null;
  hasProviderError: boolean;
};

export function parseEmailLinkFragment(hash: string): EmailLinkFragment {
  const params = new URLSearchParams(
    hash.startsWith("#") ? hash.slice(1) : hash,
  );
  const token = params.get("access_token");
  const hasProviderError = ["error", "error_code", "error_description"].some(
    (key) => params.has(key),
  );
  return {
    accessToken:
      !hasProviderError &&
      token &&
      token.length <= EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH
        ? token
        : null,
    type: params.get("type"),
    hasProviderError,
  };
}

export type FragmentBrowser = {
  location: { hash: string; pathname: string };
  history: { replaceState: (data: null, unused: string, url: string) => void };
};

/** Read once, then remove all fragment/query provider data before parsing it. */
export function consumeEmailLinkFragment(
  browser: FragmentBrowser,
): EmailLinkFragment {
  const hash = browser.location.hash;
  browser.history.replaceState(null, "", browser.location.pathname);
  return parseEmailLinkFragment(hash);
}

export type EmailLinkSnapshot = EmailLinkFragment & { captured: boolean };
const EMPTY_LINK: EmailLinkSnapshot = {
  captured: false,
  accessToken: null,
  type: null,
  hasProviderError: false,
};

/** A screen-local external store survives Strict Mode effect replay, not unmount/reload. */
export function createEmailLinkMemoryStore(retainAccessToken = true) {
  let snapshot = EMPTY_LINK;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => EMPTY_LINK,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    capture(browser: FragmentBrowser) {
      if (snapshot.captured) return;
      snapshot = { ...consumeEmailLinkFragment(browser), captured: true };
      if (!retainAccessToken) snapshot = { ...snapshot, accessToken: null };
      for (const listener of listeners) listener();
    },
    clearToken() {
      snapshot = { ...snapshot, accessToken: null };
      for (const listener of listeners) listener();
    },
  };
}

export function resetLinkState(
  link: EmailLinkFragment,
  completed: boolean,
): "success" | "form" | "invalid" {
  if (completed) return "success";
  // type=recovery is a UI hint, not proof. The server validates inbox control.
  return link.accessToken && !link.hasProviderError ? "form" : "invalid";
}

export function deriveAccountSecurityState(
  status: AccountSecurityStatus | undefined,
  authenticated: boolean,
) {
  if (!authenticated || !status) return null;
  return {
    linked: status.emailSignInLinked,
    accountEmail: status.accountEmail ?? "",
    showConnect: !status.emailSignInLinked,
    showChangePassword:
      status.emailSignInLinked &&
      status.canChangePassword &&
      status.emailAuthAvailable,
  };
}

/** Account affinity is client cache separation, never caller identity authority. */
export function accountSecurityQueryHash(
  accountId: number,
  queryKey: readonly unknown[],
): string {
  return JSON.stringify(["account-security", accountId, queryKey]);
}

/** A failed protected mutation must not start a local sign-out. */
export async function logoutEverywhereThenLocally(
  revokeAll: () => Promise<LogoutAllResult>,
  localSignOut: () => Promise<void>,
): Promise<void> {
  const result = await revokeAll();
  if (result.success !== true)
    throw new Error("Sign out of all devices was not confirmed.");
  await localSignOut();
}
