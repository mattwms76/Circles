import { type EmailAuthFailureCode } from "../../shared/email-auth-contract";

export class EmailAuthRouteError extends Error {
  constructor(
    readonly status: number,
    readonly code: EmailAuthFailureCode,
    readonly publicMessage: string,
  ) {
    super(publicMessage);
    this.name = "EmailAuthRouteError";
  }
}

export class ProviderTransportError extends Error {
  constructor() {
    super("Provider transport unavailable");
    this.name = "ProviderTransportError";
  }
}

export class ProviderCredentialError extends Error {
  constructor() {
    super("Provider credentials rejected");
    this.name = "ProviderCredentialError";
  }
}

export function emailError(code: EmailAuthFailureCode): EmailAuthRouteError {
  switch (code) {
    case "EMAIL_NOT_CONFIRMED":
      return new EmailAuthRouteError(
        403,
        code,
        "Confirm your email before signing in",
      );
    case "SAME_PASSWORD":
      return new EmailAuthRouteError(400, code, "Choose a different password");
    case "REGISTRATION_CLOSED":
      return new EmailAuthRouteError(
        403,
        code,
        "Registrations are currently closed",
      );
    case "RESET_LINK_INVALID":
      return new EmailAuthRouteError(
        401,
        code,
        "Password reset link is invalid or expired",
      );
    case "EMAIL_NOT_LINKED":
      return new EmailAuthRouteError(
        409,
        code,
        "Email sign-in is not linked to this account",
      );
    case "WEAK_PASSWORD":
      return new EmailAuthRouteError(
        400,
        code,
        "Use at least 8 characters for your password",
      );
    case "INVALID_CREDENTIALS":
      return new EmailAuthRouteError(401, code, "Invalid email or password");
    case "INVALID_EMAIL":
      return new EmailAuthRouteError(400, code, "Enter a valid email address.");
    case "REQUEST_NOT_ACCEPTED":
      return new EmailAuthRouteError(
        403,
        code,
        "Email authentication request was not accepted",
      );
    case "RATE_LIMITED":
      return new EmailAuthRouteError(
        429,
        code,
        "Too many email authentication attempts",
      );
    case "LINK_REQUIRED":
      return new EmailAuthRouteError(
        409,
        code,
        "Email identity requires account linking",
      );
    case "NOT_AUTHENTICATED":
      return new EmailAuthRouteError(401, code, "Not authenticated");
    case "UNAVAILABLE":
      return new EmailAuthRouteError(
        503,
        code,
        "Email authentication is temporarily unavailable",
      );
  }
}
