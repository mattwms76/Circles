import type { AgeBand } from "../shared/age";
import { securityControlsArmed } from "./_core/strict-runtime";

/**
 * Pluggable age-verification hook. A real provider (ID check, facial age estimation, carrier
 * check) is installed with `setAgeVerifier` at startup. Only a `verified` outcome opens Teen
 * or Adult Space. The built-in self-declaration returns `pending` unless local development
 * opts in with CIRCLES_ALLOW_SELF_DECLARED_AGE, and that opt-in is refused when security
 * controls are armed.
 */
export type AgeVerificationRequest = {
  userId: number;
  /** Server-validated `YYYY-MM-DD`. */
  dateOfBirth: string;
  /** Band the server derived from that date. */
  band: AgeBand;
};

export type AgeVerificationOutcome =
  /** Accepted on the person's word. Grants access. */
  | { status: "self_declared" }
  /** A provider confirmed the age. Grants access. */
  | { status: "verified" }
  /** A provider needs more time. The record is stored but grants no social access yet. */
  | { status: "pending" }
  /** A provider rejected the declaration. Nothing is stored; the person sees `message`. */
  | { status: "rejected"; message: string };

export interface AgeVerifier {
  /** Short stable identifier stored on the age record, e.g. `self_declared`. */
  readonly method: string;
  verify(request: AgeVerificationRequest): Promise<AgeVerificationOutcome>;
}

export const selfDeclaredAgeVerifier: AgeVerifier = {
  method: "self_declared",
  async verify() {
    if (
      process.env.CIRCLES_ALLOW_SELF_DECLARED_AGE === "true" &&
      !securityControlsArmed()
    ) {
      return { status: "self_declared" };
    }
    return { status: "pending" };
  },
};

let activeVerifier: AgeVerifier = selfDeclaredAgeVerifier;

export function getAgeVerifier(): AgeVerifier {
  return activeVerifier;
}

/** Replace the verifier (startup wiring or tests). Returns the previous one. */
export function setAgeVerifier(verifier: AgeVerifier): AgeVerifier {
  if (!/^[a-z0-9_]{1,32}$/.test(verifier.method)) {
    throw new Error(
      "Age verifier method must be 1-32 lowercase letters, digits or _",
    );
  }
  const previous = activeVerifier;
  activeVerifier = verifier;
  return previous;
}
