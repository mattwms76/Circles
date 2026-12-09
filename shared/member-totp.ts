/** Opt-in authenticator-app (TOTP) for Circles member accounts. */

export const MEMBER_TOTP_ISSUER = "Circles";
export const MEMBER_TOTP_DIGITS = 6;
export const MEMBER_TOTP_PERIOD_SECONDS = 30;
export const MEMBER_TOTP_WINDOW = 1;

export type MemberTotpStatus = {
  /** True when a verified authenticator is enrolled. */
  enabled: boolean;
  /** True when enrollment started but the first code has not been confirmed. */
  pending: boolean;
};

export type MemberTotpEnrollment = {
  /** Base32 secret for the authenticator app (shown once). */
  secret: string;
  /** otpauth:// URI for QR enrollment. */
  otpauthUrl: string;
};
