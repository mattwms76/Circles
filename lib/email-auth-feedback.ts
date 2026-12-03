import {
  EMAIL_AUTH_MAX_EMAIL_LENGTH,
  EMAIL_AUTH_MAX_PASSWORD_LENGTH,
  EMAIL_AUTH_MIN_PASSWORD_LENGTH,
} from "../shared/email-auth-contract";
import {
  EMAIL_AUTH_FAILURE_MESSAGES,
  isEmailAuthFailureCode,
} from "./email-auth-recovery";
import { t } from "./i18n";

export const EMAIL_SIGN_UP_MESSAGES = {
  get email_auth_weak_password() {
    return t("auth.useAtLeast8CharactersFor");
  },
  get email_auth_rate_limited() {
    return t("auth.tooManyAttemptsPleaseWaitAnd");
  },
  get email_auth_delivery_unavailable() {
    return t("auth.accountEmailsAreUnavailableRightNow");
  },
} as const;

export function emailAuthInputError(
  email: string,
  password: string,
  signUp: boolean,
): string | null {
  if (!email.trim() || !password)
    return t("auth.enterYourEmailAddressAndPassword");
  if (
    email.trim().length > EMAIL_AUTH_MAX_EMAIL_LENGTH ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  )
    return t("auth.enterAValidEmailAddress");
  if (password.length > EMAIL_AUTH_MAX_PASSWORD_LENGTH)
    return t("auth.yourPasswordIsTooLong");
  if (signUp && password.length < EMAIL_AUTH_MIN_PASSWORD_LENGTH)
    return EMAIL_SIGN_UP_MESSAGES.email_auth_weak_password;
  return null;
}

/** Only owned, bounded categories may become credential-form feedback. */
export function emailAuthFormFailure(error: unknown, signUp: boolean): string {
  const code =
    error && typeof error === "object" && "code" in error
      ? error.code
      : undefined;
  if (isEmailAuthFailureCode(code)) return EMAIL_AUTH_FAILURE_MESSAGES[code];
  if (
    typeof code === "string" &&
    Object.prototype.hasOwnProperty.call(EMAIL_SIGN_UP_MESSAGES, code)
  ) {
    return EMAIL_SIGN_UP_MESSAGES[code as keyof typeof EMAIL_SIGN_UP_MESSAGES];
  }
  return signUp
    ? t("auth.weCouldntCreateThatAccountPlease")
    : t("auth.emailOrPasswordIsIncorrectOr");
}
