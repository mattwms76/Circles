import type { AgeBand } from "../shared/age";
import { selfDeclaredAgeAccessEnabled } from "./age-space";

/**
 * Pluggable age-verification hook. A real provider (ID check, facial age estimation, carrier
 * check) is installed with `setAgeVerifier` at startup. The built-in self-declaration grants
 * access, so Circles works before a provider exists. With CIRCLES_REQUIRE_VERIFIED_AGE=true only
 * a `verified` outcome opens Teen or Adult Space, and self-declaration returns `pending`.
 */
export type AgeVerificationRequest = {
  userId: number;
  /** Durable server-created correlation ID; callers cannot supply verification results. */
  requestId?: string;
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
    return selfDeclaredAgeAccessEnabled()
      ? { status: "self_declared" }
      : { status: "pending" };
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

export type HttpAgeVerifierOptions = {
  endpointUrl: string;
  bearerSecret?: string;
  method?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

/**
 * Creates a provider-backed age verifier that posts `{ userId, dateOfBirth, band }` to a configured
 * HTTPS verification endpoint and parses a strict `AgeVerificationOutcome`. Any network, timeout,
 * or malformed response fails closed as `{ status: "pending" }` so unverified accounts never gain
 * access on a provider error.
 */
export function createHttpAgeVerifier(
  options: HttpAgeVerifierOptions,
): AgeVerifier {
  const method = options.method ?? "provider_webhook";
  if (!/^[a-z0-9_]{1,32}$/.test(method)) {
    throw new Error(
      "Age verifier method must be 1-32 lowercase letters, digits or _",
    );
  }
  const parsed = new URL(options.endpointUrl);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.hash
  ) {
    throw new Error("Age verifier endpoint must use https:");
  }
  const timeoutMs = Math.max(
    1_000,
    Math.min(15_000, options.timeoutMs ?? 8_000),
  );
  const fetchFn = options.fetchImpl ?? fetch;

  return {
    method,
    async verify(
      request: AgeVerificationRequest,
    ): Promise<AgeVerificationOutcome> {
      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (options.bearerSecret?.trim()) {
          headers.Authorization = `Bearer ${options.bearerSecret.trim()}`;
        }
        const response = await fetchFn(parsed.toString(), {
          method: "POST",
          headers,
          body: JSON.stringify({
            requestId: request.requestId,
            userId: request.userId,
            dateOfBirth: request.dateOfBirth,
            band: request.band,
          }),
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) return { status: "pending" };
        if (!response.body) return { status: "pending" };
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        try {
          for (;;) {
            const part = await reader.read();
            if (part.done) break;
            bytes += part.value.byteLength;
            if (bytes > 8192) return { status: "pending" };
            chunks.push(part.value);
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          status?: unknown;
          message?: unknown;
          requestId?: unknown;
          userId?: unknown;
          band?: unknown;
        };
        if (
          request.requestId &&
          (body?.requestId !== request.requestId ||
            body?.userId !== request.userId ||
            body?.band !== request.band)
        )
          return { status: "pending" };
        if (body?.status === "verified") return { status: "verified" };
        if (body?.status === "pending") return { status: "pending" };
        if (
          body?.status === "rejected" &&
          typeof body.message === "string" &&
          body.message.trim()
        ) {
          return {
            status: "rejected",
            message: body.message.trim().slice(0, 240),
          };
        }
        return { status: "pending" };
      } catch {
        return { status: "pending" };
      }
    },
  };
}

/** Server-only opt-in wiring; missing provider config selects a pending verifier, never self-declared success. */
export function installConfiguredAgeVerifier(
  environment: NodeJS.ProcessEnv = process.env,
): void {
  const mode = environment.CIRCLES_AGE_VERIFIER ?? "self_declared";
  if (mode === "self_declared") {
    setAgeVerifier(selfDeclaredAgeVerifier);
    return;
  }
  if (mode !== "http") throw new Error("Age verifier selection unavailable");
  const method = environment.CIRCLES_AGE_VERIFIER_METHOD ?? "provider_webhook";
  try {
    setAgeVerifier(
      createHttpAgeVerifier({
        endpointUrl: environment.CIRCLES_AGE_VERIFIER_URL ?? "",
        bearerSecret: environment.CIRCLES_AGE_VERIFIER_SECRET,
        method,
      }),
    );
  } catch {
    setAgeVerifier({
      method: /^[a-z0-9_]{1,32}$/.test(method) ? method : "provider_webhook",
      async verify() {
        return { status: "pending" };
      },
    });
  }
}
