/**
 * Shared Circles email/password account contract (v1).
 *
 * Supabase Auth is the primary sign-in provider. the previous platform OAuth remains only as the
 * existing-account proof used to link a legacy Circles account to email sign-in.
 * Both the Express routes and the Expo client import these values so paths,
 * limits, error codes and response shapes cannot drift.
 *
 * Privacy rules shared by every route:
 * - Email-delivery routes (resend confirmation, request password reset) always
 *   return the same generic success for unknown, unconfirmed or already-confirmed
 *   addresses. Only throttling and provider/transport outages are distinguishable.
 * - Provider access/refresh tokens are never stored by the app. A reset link's
 *   access token is held in memory only for the single reset-complete request.
 * - Password reset, password change and logout-all end every Circles session for
 *   the account (including the current one) and require a fresh sign-in.
 */

export const EMAIL_AUTH_ROUTES = {
  status: "/api/auth/email/status",
  signIn: "/api/auth/email/sign-in",
  signUp: "/api/auth/email/sign-up",
  connect: "/api/auth/email/connect",
  resendConfirmation: "/api/auth/email/resend-confirmation",
  requestPasswordReset: "/api/auth/email/password-reset/request",
  completePasswordReset: "/api/auth/email/password-reset/complete",
  changePassword: "/api/auth/email/password/change",
} as const;

/** App pages that Supabase email links return to (path only; origin is server-chosen). */
export const EMAIL_AUTH_RETURN_PATHS = {
  confirmed: "/account/confirmed",
  reset: "/account/reset",
} as const;

export const EMAIL_AUTH_MIN_PASSWORD_LENGTH = 8;
export const EMAIL_AUTH_MAX_PASSWORD_LENGTH = 1_024;
export const EMAIL_AUTH_MAX_EMAIL_LENGTH = 320;
/** Upper bound for a provider access token copied from a reset link fragment. */
export const EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH = 8_192;
/** Client-side cooldown between repeated confirmation/reset email requests. */
export const EMAIL_AUTH_RESEND_COOLDOWN_MS = 60_000;
/** Circles application sessions keep the existing fixed lifetime in v1. */
export const EMAIL_AUTH_SESSION_LIFETIME_HOURS = 12;

export type EmailAuthClientKind = "web" | "native";

export type EmailAuthFailureCode =
  | "INVALID_CREDENTIALS"
  | "INVALID_EMAIL"
  | "EMAIL_NOT_CONFIRMED"
  | "REQUEST_NOT_ACCEPTED"
  | "RATE_LIMITED"
  | "LINK_REQUIRED"
  | "UNAVAILABLE"
  | "WEAK_PASSWORD"
  | "SAME_PASSWORD"
  | "NOT_AUTHENTICATED"
  | "REGISTRATION_CLOSED"
  | "RESET_LINK_INVALID"
  | "EMAIL_NOT_LINKED";

/** Every non-2xx email-auth REST response body. */
export type EmailAuthFailureBody = {
  error: string;
  code: EmailAuthFailureCode;
};

export type EmailAuthStatus = {
  enabled: boolean;
  ready: boolean;
  emailEnabled: boolean;
  googleEnabled: boolean;
  confirmationRequired: true;
};

/** POST resendConfirmation / requestPasswordReset body. */
export type EmailDeliveryRequestBody = {
  email: string;
  client: EmailAuthClientKind;
};

/** Generic, enumeration-safe success for both email-delivery routes. */
export type EmailDeliveryRequestResult = {
  success: true;
  delivery: "requested";
};

/** POST completePasswordReset body. accessToken comes from the reset link fragment. */
export type PasswordResetCompleteBody = {
  accessToken: string;
  password: string;
  client: EmailAuthClientKind;
};

/** POST changePassword body. email is the account's email sign-in address. */
export type PasswordChangeBody = {
  email: string;
  currentPassword: string;
  newPassword: string;
  client: EmailAuthClientKind;
};

/**
 * Result of password reset/change. The password was updated at the provider.
 * sessionsRevoked=false means Circles could not end existing sessions right now;
 * the UI must say so and point the user to "Sign out of all devices".
 */
export type PasswordUpdateResult = {
  success: true;
  signInRequired: true;
  sessionsRevoked: boolean;
};

/** tRPC auth.security (protected query). */
export type AccountSecurityStatus = {
  /** A Supabase email identity is linked to this Circles account. */
  emailSignInLinked: boolean;
  /** The account's stored email (own data only), used to prefill forms. */
  accountEmail: string | null;
  /** Email auth is enabled and ready, and an email identity is linked. */
  canChangePassword: boolean;
  /** Email auth is enabled and ready on this server. */
  emailAuthAvailable: boolean;
  sessionLifetimeHours: typeof EMAIL_AUTH_SESSION_LIFETIME_HOURS;
};

/** tRPC auth.logoutAll (protected mutation). */
export type LogoutAllResult = {
  success: true;
};
