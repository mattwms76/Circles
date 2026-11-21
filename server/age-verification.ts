import type { AgeBand } from "../shared/age";

/**
 * Pluggable age-verification hook. Circles currently accepts a self-declared date of birth; a
 * real provider (ID check, facial age estimation, carrier check) can be dropped in later by
 * calling `setAgeVerifier` at startup without touching the age gate or any space filter.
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
    return { status: "self_declared" };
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
