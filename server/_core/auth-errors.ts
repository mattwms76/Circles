import { DatabaseUnavailableError } from "../db-errors";

/**
 * Raised when the system that decides "who is this?" is broken (session store unreachable,
 * identity sync failing), as opposed to the caller presenting an invalid or expired
 * credential. The two must never look alike: an invalid session means "signed out", an
 * infrastructure failure means "try again shortly" and must not sign anyone out or fall
 * through to anonymous access.
 */
export class AuthInfrastructureError extends Error {
  constructor() {
    super("Authentication is temporarily unavailable");
    this.name = "AuthInfrastructureError";
  }
}

export function isAuthInfrastructureError(error: unknown): boolean {
  return (
    error instanceof AuthInfrastructureError ||
    error instanceof DatabaseUnavailableError
  );
}
