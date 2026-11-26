import {
  EMAIL_AUTH_RETURN_PATHS,
  EMAIL_AUTH_MIN_PASSWORD_LENGTH,
  EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH,
} from "../../shared/email-auth-contract";
import type { Request } from "express";

import { type VerifiedEmailIdentity } from "./email-identity";

import { isLoopbackApiHost } from "./cors";
import {
  configuredFrontendOrigins,
  parseExactFrontendOrigin,
} from "./frontend-origins";

import {
  EMAIL_AUTH_SETTINGS_CACHE_TTL_MS,
  EMAIL_AUTH_TIMEOUT_MS,
  EmailAuthConfig,
  EmailClient,
  FetchImplementation,
  MAX_PROVIDER_RESPONSE_BYTES,
  ProviderAvailabilityCache,
  ProviderSettingsResponse,
  ProviderTokenResponse,
  ProviderUserResponse,
  supabaseAuthOrigin,
} from "./email-auth-types";
import {
  EmailAuthRouteError,
  ProviderCredentialError,
  ProviderTransportError,
  emailError,
} from "./email-auth-errors";
import {
  isAllowedEmailWebOrigin,
  isUuid,
  normalizeEmail,
  optionalDisplayName,
  requestHeader,
} from "./email-auth-input";

// Cache public /settings availability only in-process. The public key is never in
// a cache value or response, and each fetch implementation has its own test seam.
export const providerAvailabilityCache = new Map<
  FetchImplementation,
  Map<string, ProviderAvailabilityCache>
>();

export function configuredEmailAuth(
  environment: NodeJS.ProcessEnv = process.env,
): EmailAuthConfig | null {
  if (environment.CIRCLES_EMAIL_AUTH_ENABLED !== "true") return null;
  const authUrl = environment.SUPABASE_AUTH_URL;
  const publishableKey = environment.SUPABASE_AUTH_PUBLISHABLE_KEY;
  const expectedOrigin = supabaseAuthOrigin(environment);
  // The path-free canonical project origin is intentionally exact. No env default
  // exists for either URL or key, and a service-role/legacy JWT key is rejected.
  if (
    expectedOrigin === null ||
    authUrl !== expectedOrigin ||
    typeof publishableKey !== "string" ||
    !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(publishableKey)
  ) {
    return null;
  }
  return { authUrl, publishableKey };
}

export function hasConfirmedEmailIdentity(
  response: ProviderUserResponse,
): boolean {
  if (
    typeof response.email_confirmed_at !== "string" ||
    !response.email_confirmed_at
  ) {
    return false;
  }
  // Current Supabase /user responses include identities. If it is returned, it
  // must actually contain the email provider; older compatible responses still
  // rely on password grant plus the confirmed-email timestamp.
  if (response.identities === undefined) return true;
  return (
    Array.isArray(response.identities) &&
    response.identities.some(
      (identity) =>
        identity &&
        typeof identity === "object" &&
        (identity as Record<string, unknown>).provider === "email",
    )
  );
}

export function requireProviderContinuation(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ProviderTransportError();
}

export async function boundedJson(
  response: Response,
  signal: AbortSignal,
  tolerateInvalidJson = false,
): Promise<unknown> {
  requireProviderContinuation(signal);
  const declaredLength = response.headers.get("content-length");
  if (declaredLength && Number(declaredLength) > MAX_PROVIDER_RESPONSE_BYTES) {
    throw new ProviderTransportError();
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ProviderTransportError();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  // Fetch implementations may resolve headers before a stalled body and may not
  // propagate abort to a custom stream. Cancel the actual reader as well.
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    requireProviderContinuation(signal);
    while (true) {
      const next = await reader.read();
      requireProviderContinuation(signal);
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > MAX_PROVIDER_RESPONSE_BYTES) {
        throw new ProviderTransportError();
      }
      chunks.push(next.value);
    }
  } catch (error) {
    if (error instanceof ProviderTransportError) throw error;
    throw new ProviderTransportError();
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }

  try {
    return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } catch {
    if (tolerateInvalidJson) return null;
    throw new ProviderTransportError();
  }
}

export async function providerRequest<T>(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  path: string,
  init: RequestInit,
  consume: (response: Response, signal: AbortSignal) => Promise<T>,
  callerSignal?: AbortSignal,
): Promise<T> {
  requireProviderContinuation(callerSignal);
  const controller = new AbortController();
  let response: Response | undefined;
  let disposal: Promise<void> | undefined;
  const dispose = (): Promise<void> => {
    if (!response?.body) return Promise.resolve();
    // boundedJson releases its reader before this runs. Disposal is covered by
    // the same deadline, including providers whose cancellation never settles.
    disposal ??= response.body.cancel().catch(() => undefined);
    return disposal;
  };
  let rejectInterrupted!: (error: ProviderTransportError) => void;
  const interrupted = new Promise<never>((_resolve, reject) => {
    rejectInterrupted = reject;
  });
  const onAbort = () => {
    rejectInterrupted(new ProviderTransportError());
    void dispose();
  };
  const onCallerAbort = () => controller.abort();
  controller.signal.addEventListener("abort", onAbort, { once: true });
  callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), EMAIL_AUTH_TIMEOUT_MS);
  try {
    const operation = Promise.resolve().then(async () => {
      requireProviderContinuation(controller.signal);
      response = await fetchImpl(new URL(path, config.authUrl), {
        ...init,
        redirect: "error",
        signal: controller.signal,
        headers: {
          apikey: config.publishableKey,
          ...(init.headers ?? {}),
        },
      });
      try {
        requireProviderContinuation(controller.signal);
        return await consume(response, controller.signal);
      } finally {
        await dispose();
      }
    });
    // The race also bounds non-cooperative fetch/cancel promises. Late response
    // headers still enter the finally above and dispose rather than being leaked.
    return await Promise.race([operation, interrupted]);
  } catch (error) {
    controller.abort();
    if (
      error instanceof ProviderCredentialError ||
      error instanceof EmailAuthRouteError
    ) {
      throw error;
    }
    throw new ProviderTransportError();
  } finally {
    clearTimeout(timer);
    controller.signal.removeEventListener("abort", onAbort);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}

export async function providerEmailAvailability(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  now: number,
  signal?: AbortSignal,
): Promise<boolean> {
  requireProviderContinuation(signal);
  const fingerprint = `${config.authUrl}\u0000${config.publishableKey}`;
  let entries = providerAvailabilityCache.get(fetchImpl);
  if (!entries) {
    entries = new Map();
    providerAvailabilityCache.set(fetchImpl, entries);
  }
  const cached = entries.get(fingerprint);
  if (cached && now - cached.checkedAt < EMAIL_AUTH_SETTINGS_CACHE_TTL_MS) {
    return cached.available;
  }

  let available = false;
  try {
    // Public, safe availability probe only: no end-user credential, password,
    // session, auth.users data, or provider token is supplied or returned.
    available = await providerRequest(
      fetchImpl,
      config,
      "/auth/v1/settings",
      {
        method: "GET",
        headers: { accept: "application/json" },
      },
      async (response, requestSignal) => {
        if (!response.ok) return false;
        const settings = (await boundedJson(
          response,
          requestSignal,
        )) as ProviderSettingsResponse;
        return settings?.external?.email === true;
      },
      signal,
    );
  } catch {
    available = false;
  }
  if (!signal?.aborted) entries.set(fingerprint, { checkedAt: now, available });
  return available;
}

export async function authenticateSupabasePassword(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  email: string,
  password: string,
  signal?: AbortSignal,
): Promise<VerifiedEmailIdentity & { accessToken: string }> {
  const token = await providerRequest(
    fetchImpl,
    config,
    "/auth/v1/token?grant_type=password",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    },
    async (response, requestSignal) => {
      if (!response.ok)
        await rejectProviderResponse(response, requestSignal, "credentials");
      return (await boundedJson(
        response,
        requestSignal,
      )) as ProviderTokenResponse;
    },
    signal,
  );
  const accessToken = token?.access_token;
  if (
    typeof accessToken !== "string" ||
    accessToken.length < 16 ||
    accessToken.length > EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH
  ) {
    throw new ProviderCredentialError();
  }

  const user = await providerRequest(
    fetchImpl,
    config,
    "/auth/v1/user",
    {
      method: "GET",
      headers: { authorization: `Bearer ${accessToken}` },
    },
    async (response, requestSignal) => {
      if (!response.ok)
        await rejectProviderResponse(response, requestSignal, "credentials");
      return (await boundedJson(
        response,
        requestSignal,
      )) as ProviderUserResponse;
    },
    signal,
  );
  const subject = typeof user?.id === "string" ? user.id.toLowerCase() : "";
  const confirmedEmail = normalizeEmail(user?.email);
  if (!isUuid(subject) || !confirmedEmail || !hasConfirmedEmailIdentity(user)) {
    throw new ProviderCredentialError();
  }
  return {
    accessToken,
    subject,
    email: confirmedEmail,
    name: optionalDisplayName(user.user_metadata),
  };
}

export async function requestSupabaseSignup(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  email: string,
  password: string,
  signal?: AbortSignal,
  redirectOrigin?: string,
): Promise<void> {
  // Successful registration remains confirmation-only. Provider credentials,
  // identities and sessions are never returned to the caller.
  if (password.length < EMAIL_AUTH_MIN_PASSWORD_LENGTH)
    throw emailError("WEAK_PASSWORD");
  await providerRequest(
    fetchImpl,
    config,
    providerRedirectPath(
      "/auth/v1/signup",
      redirectOrigin,
      EMAIL_AUTH_RETURN_PATHS.confirmed,
    ),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    },
    async (response, requestSignal) => {
      if (response.ok) return;
      if (response.status === 429) throw emailError("RATE_LIMITED");
      if (response.status >= 500) throw new ProviderTransportError();
      const failure = await providerFailure(response, requestSignal);
      if (failure.code === "over_email_send_rate_limit")
        throw emailError("RATE_LIMITED");
      if (
        failure.code === "user_already_exists" ||
        failure.code === "email_exists" ||
        failure.message === "User already registered"
      )
        return;
      if (failure.code === "weak_password") throw emailError("WEAK_PASSWORD");
      // An address the provider rejects as undeliverable is the one client error
      // named back to the form, without the provider's text.
      if (failure.code === "email_address_invalid")
        throw emailError("INVALID_EMAIL");
      // An address the provider rejects as undeliverable is the one client error
      // named back to the form, without the provider's text.
      if (failure.code === "email_address_invalid")
        throw emailError("INVALID_EMAIL");
      // Do not claim an email was sent when registration or delivery was rejected.
      throw emailError("UNAVAILABLE");
    },
    signal,
  );
}

/** Never derive link destinations from Host or any forwarding host header. */
export function emailRedirectOrigin(
  req: Request,
  client: EmailClient,
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const configured = environment.CIRCLES_EMAIL_REDIRECT_ORIGIN;
  if (configured) {
    const exact = parseExactFrontendOrigin(configured);
    if (!exact) throw emailError("UNAVAILABLE");
    return exact;
  }
  if (client === "web") {
    const origin = requestHeader(req, "origin");
    if (origin && isAllowedEmailWebOrigin(req, origin)) return origin;
    return undefined;
  }
  const candidates = [...configuredFrontendOrigins(environment)].filter(
    (origin) => !isLoopbackApiHost(new URL(origin).hostname),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function providerRedirectPath(
  path: string,
  origin: string | undefined,
  returnPath: string,
): string {
  return origin
    ? `${path}?${new URLSearchParams({ redirect_to: origin + returnPath })}`
    : path;
}

export async function providerFailure(
  response: Response,
  signal: AbortSignal,
  tolerateInvalidJson = false,
): Promise<{ code: string; message: unknown }> {
  if (!response.body) return { code: "", message: undefined };
  const value = await boundedJson(response, signal, tolerateInvalidJson);
  const object =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    // Modern Supabase uses a numeric HTTP code and a distinct error_code.
    code:
      typeof object.error_code === "string"
        ? object.error_code
        : typeof object.code === "string"
          ? object.code
          : typeof object.error === "string"
            ? object.error
            : "",
    message: object.msg ?? object.message ?? object.error_description,
  };
}

export async function rejectProviderResponse(
  response: Response,
  signal: AbortSignal,
  context: "credentials" | "reset" | "update",
): Promise<never> {
  if (response.status === 429) throw emailError("RATE_LIMITED");
  if (response.status >= 500) throw new ProviderTransportError();
  if (
    context === "reset" &&
    (response.status === 401 || response.status === 403)
  ) {
    throw emailError("RESET_LINK_INVALID");
  }
  const failure = await providerFailure(response, signal);
  if (failure.code === "over_email_send_rate_limit")
    throw emailError("RATE_LIMITED");
  if (failure.code === "weak_password") throw emailError("WEAK_PASSWORD");
  // An address the provider rejects as undeliverable is the one client error
  // named back to the form, without the provider's text.
  if (failure.code === "email_address_invalid")
    throw emailError("INVALID_EMAIL");
  if (failure.code === "same_password") throw emailError("SAME_PASSWORD");
  if (failure.code === "reauthentication_needed")
    throw emailError("REQUEST_NOT_ACCEPTED");
  if (context === "credentials") {
    if (failure.code === "email_not_confirmed")
      throw emailError("EMAIL_NOT_CONFIRMED");
    throw new ProviderCredentialError();
  }
  throw emailError(
    context === "reset" ? "RESET_LINK_INVALID" : "REQUEST_NOT_ACCEPTED",
  );
}

export async function requestSupabaseDelivery(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  path: string,
  email: string,
  signup: boolean,
  signal: AbortSignal,
): Promise<void> {
  await providerRequest(
    fetchImpl,
    config,
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signup ? { type: "signup", email } : { email }),
    },
    async (response, requestSignal) => {
      if (response.status === 429) throw emailError("RATE_LIMITED");
      if (response.status >= 500) throw new ProviderTransportError();
      if (!response.ok) {
        const failure = await providerFailure(response, requestSignal, true);
        if (failure.code === "over_email_send_rate_limit")
          throw emailError("RATE_LIMITED");
      }
      // All remaining 2xx/4xx responses are deliberately indistinguishable.
    },
    signal,
  );
}

export async function validateResetToken(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  accessToken: string,
  signal: AbortSignal,
): Promise<VerifiedEmailIdentity> {
  const user = await providerRequest(
    fetchImpl,
    config,
    "/auth/v1/user",
    {
      method: "GET",
      headers: { authorization: `Bearer ${accessToken}` },
    },
    async (response, requestSignal) => {
      if (!response.ok)
        await rejectProviderResponse(response, requestSignal, "reset");
      return (await boundedJson(
        response,
        requestSignal,
      )) as ProviderUserResponse;
    },
    signal,
  );
  const subject = typeof user?.id === "string" ? user.id.toLowerCase() : "";
  const email = normalizeEmail(user?.email);
  if (
    !isUuid(subject) ||
    !email ||
    typeof user.email_confirmed_at !== "string" ||
    !user.email_confirmed_at
  )
    throw emailError("RESET_LINK_INVALID");
  return { subject, email, name: optionalDisplayName(user.user_metadata) };
}

export async function updateProviderPassword(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  accessToken: string,
  password: string,
  signal: AbortSignal,
  reset: boolean,
): Promise<void> {
  let updated = false;
  try {
    await providerRequest(
      fetchImpl,
      config,
      "/auth/v1/user",
      {
        method: "PUT",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ password }),
      },
      async (response, requestSignal) => {
        if (!response.ok)
          await rejectProviderResponse(
            response,
            requestSignal,
            reset ? "reset" : "update",
          );
        updated = true;
      },
      signal,
    );
  } catch (error) {
    // Once a successful provider response acknowledged the irreversible update,
    // a disposal timeout/disconnect must not stop the subsequent watermark write.
    // A transport failure before acknowledgement remains a fail-closed failure.
    if (!updated) throw error;
  }
}

export async function logoutProviderGlobally(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  accessToken: string,
  signal: AbortSignal,
): Promise<void> {
  try {
    await providerRequest(
      fetchImpl,
      config,
      "/auth/v1/logout?scope=global",
      {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}` },
      },
      async () => undefined,
      signal,
    );
  } catch {
    // Password update already committed. Never let a best-effort provider logout
    // failure (or caller disconnect) prevent durable Circles revocation.
  }
}
