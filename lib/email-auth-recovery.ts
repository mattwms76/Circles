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
import { t } from "./i18n";

export const passwordResetRequestMessage = () =>
  t("auth.ifAnAccountExistsForThat");
export const confirmationRequestMessage = () =>
  t("auth.ifConfirmationIsNeededForThat");
export const passwordResetSuccessMessage = () =>
  t("auth.passwordUpdatedSignInWithYour");
export const passwordChangeSuccessMessage = () =>
  t("auth.passwordChangedSignInWithYour");
export const sessionsNotRevokedWarning = () =>
  t("auth.weCouldntEndAllExistingSessions");

/** This exhaustive map contains only owned copy, never provider descriptions. */
export const EMAIL_AUTH_FAILURE_MESSAGES: Record<EmailAuthFailureCode, string> =
  {
    get INVALID_CREDENTIALS() {
      return t("auth.emailOrCurrentPasswordIsIncorrect");
    },
    get INVALID_EMAIL() {
      return t("auth.enterAValidEmailAddress");
    },
    get EMAIL_NOT_CONFIRMED() {
      return t("auth.confirmYourEmailBeforeSigningIn");
    },
    get REQUEST_NOT_ACCEPTED() {
      return t("auth.thisRequestCouldNotBeAccepted");
    },
    get RATE_LIMITED() {
      return t("auth.tooManyAttemptsPleaseWaitAnd");
    },
    get LINK_REQUIRED() {
      return t("auth.thisVerifiedEmailMustBeConnected2");
    },
    get UNAVAILABLE() {
      return t("auth.emailAuthenticationIsUnavailableRightNow");
    },
    get WEAK_PASSWORD() {
      return t("auth.chooseAStrongerPasswordWithAt");
    },
    get SAME_PASSWORD() {
      return t("auth.chooseAPasswordDifferentFromYour");
    },
    get NOT_AUTHENTICATED() {
      return t("auth.signInAgainBeforeChangingYour");
    },
    get REGISTRATION_CLOSED() {
      return t("auth.newAccountRegistrationIsClosedRight");
    },
    get RESET_LINK_INVALID() {
      return t("auth.thisResetLinkIsInvalidOr");
    },
    get EMAIL_NOT_LINKED() {
      return t("auth.emailSignInIsNotLinked");
    },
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
    ? t("auth.enterAValidEmailAddress")
    : null;
}

export function newPasswordInputError(
  password: string,
  confirmation: string,
): string | null {
  if (password.length < EMAIL_AUTH_MIN_PASSWORD_LENGTH)
    return t("auth.useAtLeastCharactersForYour", {
      EMAIL_AUTH_MIN_PASSWORD_LENGTH,
    });
  if (password.length > EMAIL_AUTH_MAX_PASSWORD_LENGTH)
    return t("auth.yourPasswordIsTooLong");
  if (password !== confirmation) return t("auth.yourPasswordsDontMatch");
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
    throw new Error(t("auth.signOutOfAllDevicesWas"));
  await localSignOut();
}
