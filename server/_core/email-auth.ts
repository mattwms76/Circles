import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import { assertPlatformFeature } from "../platform-settings";
import {
  EMAIL_AUTH_ROUTES,
  EMAIL_AUTH_RETURN_PATHS,
  EMAIL_AUTH_MIN_PASSWORD_LENGTH,
  EMAIL_AUTH_MAX_PASSWORD_LENGTH,
  EMAIL_AUTH_MAX_EMAIL_LENGTH,
  EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH,
  type EmailAuthClientKind,
  type EmailAuthFailureCode,
  type EmailAuthStatus,
  type EmailDeliveryRequestBody,
  type EmailDeliveryRequestResult,
  type PasswordResetCompleteBody,
  type PasswordChangeBody,
  type PasswordUpdateResult,
} from "../../shared/email-auth-contract";
import type { Express, Request, Response as ExpressResponse } from "express";
import { APPLICATION_SESSION_TTL_MS } from "../../shared/const.js";
import {
  EmailIdentityLinkRequiredError,
  EmailIdentityUnavailableError,
  emailIdentityStore,
  type EmailIdentityStore,
  type LinkedEmailIdentity,
  type VerifiedEmailIdentity,
} from "./email-identity";
import {
  canIssueSessionCookie,
  setSessionCookie,
  clearAcceptedSessionCookies,
} from "./cookies";
import { isLoopbackApiHost, trustedFrontendWebOrigins } from "./cors";
import {
  configuredFrontendOrigins,
  parseExactFrontendOrigin,
} from "./frontend-origins";
import { sdk } from "./sdk";
export type { EmailAuthStatus } from "../../shared/email-auth-contract";

/** Exact deployment-owned Supabase Auth origin; no configurable host aliases exist. */
export const SUPABASE_AUTH_URL = "https://vvclcsqletcxzoaayqzq.supabase.co";
export const EMAIL_AUTH_TIMEOUT_MS = 8_000;
export const EMAIL_AUTH_SETTINGS_CACHE_TTL_MS = 30_000;
export const MAX_EMAIL_LENGTH = EMAIL_AUTH_MAX_EMAIL_LENGTH;
export const MAX_PASSWORD_LENGTH = EMAIL_AUTH_MAX_PASSWORD_LENGTH;
export const MAX_PROVIDER_RESPONSE_BYTES = 64 * 1_024;
// Reset access tokens plus two bounded passwords fit within the small parser.
export const MAX_EMAIL_AUTH_BODY_BYTES = 12 * 1_024;
export const EMAIL_AUTH_JSON_BODY_LIMIT = "12kb";
export const EMAIL_AUTH_ACCOUNT_THROTTLE_LIMIT = 8;
export const EMAIL_AUTH_NETWORK_THROTTLE_LIMIT = 32;
export const EMAIL_AUTH_GLOBAL_THROTTLE_LIMIT = 256;
/** Historical export retained for focused callers; it is the account budget. */
export const EMAIL_AUTH_THROTTLE_LIMIT = EMAIL_AUTH_ACCOUNT_THROTTLE_LIMIT;
export const EMAIL_AUTH_THROTTLE_WINDOW_MS = 60_000;
export const EMAIL_AUTH_THROTTLE_MAX_ENTRIES = 4_096;

type EmailClient = EmailAuthClientKind;
type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

type ProviderTokenResponse = {
  access_token?: unknown;
};

type ProviderUserResponse = {
  id?: unknown;
  email?: unknown;
  email_confirmed_at?: unknown;
  user_metadata?: unknown;
  identities?: unknown;
};

type ProviderSettingsResponse = {
  external?: { email?: unknown };
};

type EmailAuthConfig = {
  authUrl: string;
  publishableKey: string;
};

class EmailAuthRouteError extends Error {
  constructor(
    readonly status: number,
    readonly code: EmailAuthFailureCode,
    readonly publicMessage: string,
  ) {
    super(publicMessage);
    this.name = "EmailAuthRouteError";
  }
}

class ProviderTransportError extends Error {
  constructor() {
    super("Provider transport unavailable");
    this.name = "ProviderTransportError";
  }
}

class ProviderCredentialError extends Error {
  constructor() {
    super("Provider credentials rejected");
    this.name = "ProviderCredentialError";
  }
}

type AuthenticatedActor = {
  id: number;
  openId: string;
  name: string | null;
  isCron?: boolean;
};

type EmailAuthSdk = {
  authenticateRequest(request: Request): Promise<AuthenticatedActor>;
  createSessionToken(
    openId: string,
    options?: {
      expiresInMs?: number;
      name?: string;
      userId?: number;
      authenticatedAt?: number;
    },
  ): Promise<string>;
  revokeAllSessions(openId: string): Promise<void>;
};

type EmailAuthIdentityStore = Pick<
  EmailIdentityStore,
  | "isReady"
  | "resolveForSignIn"
  | "linkToExistingUser"
  | "findLinkedUserBySubject"
  | "listSubjectsForUser"
>;

export type EmailAuthStatusDependencies = {
  fetchImpl?: FetchImplementation;
  identityStore?: EmailAuthIdentityStore;
  now?: () => number;
  environment?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
};

export type EmailAuthRouteDependencies = EmailAuthStatusDependencies & {
  sdkServer?: EmailAuthSdk;
  throttle?: EmailAuthAdmission;
  assertRegistrationsOpen?: () => Promise<void>;
};

type ProviderAvailabilityCache = {
  checkedAt: number;
  available: boolean;
};

// Cache public /settings availability only in-process. The public key is never in
// a cache value or response, and each fetch implementation has its own test seam.
const providerAvailabilityCache = new Map<
  FetchImplementation,
  Map<string, ProviderAvailabilityCache>
>();

function configuredEmailAuth(
  environment: NodeJS.ProcessEnv = process.env,
): EmailAuthConfig | null {
  if (environment.CIRCLES_EMAIL_AUTH_ENABLED !== "true") return null;
  const authUrl = environment.SUPABASE_AUTH_URL;
  const publishableKey = environment.SUPABASE_AUTH_PUBLISHABLE_KEY;
  // The path-free canonical project origin is intentionally exact. No env default
  // exists for either URL or key, and a service-role/legacy JWT key is rejected.
  if (
    authUrl !== SUPABASE_AUTH_URL ||
    typeof publishableKey !== "string" ||
    !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(publishableKey)
  ) {
    return null;
  }
  return { authUrl, publishableKey };
}

/** Feature state alone; configuration/provider/storage readiness is checked separately. */
export function isEmailAuthEnabled(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  return environment.CIRCLES_EMAIL_AUTH_ENABLED === "true";
}

function emailError(code: EmailAuthFailureCode): EmailAuthRouteError {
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

function requestHeader(req: Request, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  return typeof value === "string" ? value : undefined;
}

function isAllowedEmailWebOrigin(req: Request, origin: string): boolean {
  const exact = parseExactFrontendOrigin(origin);
  if (!exact) return false;
  if (trustedFrontendWebOrigins().has(exact)) return true;
  return (
    isLoopbackApiHost(req.hostname) && configuredFrontendOrigins().has(exact)
  );
}

function enforceBrowserOrNativeRequest(
  req: Request,
  client: EmailClient,
): void {
  const origin = requestHeader(req, "origin");
  const secFetchSite = requestHeader(req, "sec-fetch-site");
  const secFetchMode = requestHeader(req, "sec-fetch-mode");
  const secFetchDest = requestHeader(req, "sec-fetch-dest");

  if (client === "native") {
    // Browser requests cannot opt into the origin-less native path. Real native
    // fetch has no Sec-Fetch metadata and must declare client:native explicitly.
    if (origin || secFetchSite || secFetchMode || secFetchDest) {
      throw emailError("REQUEST_NOT_ACCEPTED");
    }
    return;
  }

  if (!origin || !isAllowedEmailWebOrigin(req, origin)) {
    throw emailError("REQUEST_NOT_ACCEPTED");
  }
  if (
    secFetchSite &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "same-site"
  ) {
    throw emailError("REQUEST_NOT_ACCEPTED");
  }
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (
    email.length < 3 ||
    email.length > MAX_EMAIL_LENGTH ||
    /\s/.test(email) ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
  ) {
    return null;
  }
  return email;
}

function passwordFrom(value: unknown): string | null {
  // Passwords are intentionally not trimmed or normalized. Leading/trailing
  // spaces are credentials, while length keeps body processing bounded.
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > MAX_PASSWORD_LENGTH
  ) {
    return null;
  }
  return value;
}

function exactBody(
  body: unknown,
  keys: readonly string[],
): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const object = body as Record<string, unknown>;
  const received = Object.keys(object);
  if (
    received.length !== keys.length ||
    received.some((key) => !keys.includes(key))
  ) {
    return null;
  }
  return object;
}

function parseCredentialBody(
  body: unknown,
  needsClient: boolean,
): { email: string; password: string; client?: EmailClient } {
  const object = exactBody(
    body,
    needsClient ? ["email", "password", "client"] : ["email", "password"],
  );
  const email = object ? normalizeEmail(object.email) : null;
  const password = object ? passwordFrom(object.password) : null;
  const client = object?.client;
  if (
    !object ||
    !email ||
    !password ||
    (needsClient && client !== "web" && client !== "native")
  ) {
    throw emailError("INVALID_CREDENTIALS");
  }
  return {
    email,
    password,
    ...(needsClient ? { client: client as EmailClient } : {}),
  };
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function optionalDisplayName(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const fullName = (value as Record<string, unknown>).full_name;
  if (typeof fullName !== "string") return null;
  const name = fullName.trim();
  return name.length > 0 && Array.from(name).length <= 120 ? name : null;
}

function hasConfirmedEmailIdentity(response: ProviderUserResponse): boolean {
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

function requireProviderContinuation(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ProviderTransportError();
}

async function boundedJson(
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

async function providerRequest<T>(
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

async function providerEmailAvailability(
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

/** Checks only the private mapping table through the restricted runtime role. */
export async function checkEmailIdentityReadiness(
  identityStore: EmailAuthIdentityStore = emailIdentityStore,
): Promise<boolean> {
  try {
    return await identityStore.isReady();
  } catch {
    return false;
  }
}

/**
 * Exact public status DTO used by both the REST route and parent readiness code.
 * When disabled it performs no store/provider work, so existing readiness behavior
 * remains unchanged. When enabled every unavailable/misconfigured dependency is
 * fail-closed; the safe provider settings GET is bounded and short-TTL cached.
 */
export async function getEmailAuthStatus(
  dependencies: EmailAuthStatusDependencies = {},
): Promise<EmailAuthStatus> {
  const environment = dependencies.environment ?? process.env;
  const enabled = isEmailAuthEnabled(environment);
  if (!enabled) {
    return {
      enabled: false,
      ready: false,
      emailEnabled: false,
      googleEnabled: false,
      confirmationRequired: true,
    };
  }

  const config = configuredEmailAuth(environment);
  if (!config) {
    return {
      enabled: true,
      ready: false,
      emailEnabled: false,
      googleEnabled: false,
      confirmationRequired: true,
    };
  }

  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const now = (dependencies.now ?? Date.now)();
  const [mappingReady, providerReady] = await Promise.all([
    checkEmailIdentityReadiness(
      dependencies.identityStore ?? emailIdentityStore,
    ),
    providerEmailAvailability(fetchImpl, config, now, dependencies.signal),
  ]);
  const ready = mappingReady && providerReady;
  return {
    enabled: true,
    ready,
    emailEnabled: ready,
    googleEnabled: false,
    confirmationRequired: true,
  };
}

async function authenticateSupabasePassword(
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

function parseResetBody(body: unknown): { email: string; client: EmailClient } {
  const object = exactBody(body, ["email", "client"]);
  const email = object ? normalizeEmail(object.email) : null;
  const client = object?.client;
  if (!object || !email || (client !== "web" && client !== "native")) {
    throw emailError("INVALID_CREDENTIALS");
  }
  return { email, client };
}

async function requestSupabasePasswordReset(
  fetchImpl: FetchImplementation,
  config: EmailAuthConfig,
  email: string,
): Promise<void> {
  // The provider response is never returned. A missing account and a sent mail
  // look the same to the caller, and no session or recovery token is minted here.
  const response = await providerRequest(
    fetchImpl,
    config,
    "/auth/v1/recover",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    },
  );
  try {
    if (response.status === 429) throw emailError("RATE_LIMITED");
    if (response.status >= 500) throw new ProviderTransportError();
  } finally {
    if (response.body) await response.body.cancel().catch(() => undefined);
  }
}

async function providerClientErrorCode(
  response: Response,
): Promise<string | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total <= MAX_PROVIDER_RESPONSE_BYTES) {
      const next = await reader.read();
      if (next.done || !next.value) break;
      total += next.value.byteLength;
      if (total > MAX_PROVIDER_RESPONSE_BYTES) return null;
      chunks.push(next.value);
    }
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const candidate = record.error_code ?? record.error;
  return typeof candidate === "string" && /^[a-z0-9_]{1,64}$/.test(candidate)
    ? candidate
    : null;
}

async function requestSupabaseSignup(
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

function identityOnly(identity: VerifiedEmailIdentity): VerifiedEmailIdentity {
  return {
    subject: identity.subject,
    email: identity.email,
    name: identity.name,
  };
}

type PlatformSettingsDatabase = Parameters<typeof assertPlatformFeature>[0];

/**
 * Email sign-up registration gate over an explicit database getter. Production
 * uses the shared getDb; isolated drills pass their fixture database so they
 * exercise this exact gate and the real platform-settings reader.
 */
export function createEmailRegistrationGate(
  getDatabase: () => Promise<PlatformSettingsDatabase | null | undefined>,
): () => Promise<void> {
  return async () => {
    // Mirror first-user allocation: inactive integration preserves legacy admission;
    // active integration never defaults open when its optional reader is missing.
    if (process.env.CIRCLES_PLATFORM_SETTINGS_ENABLED !== "true") return;
    const database = await getDatabase();
    if (!database) throw emailError("UNAVAILABLE");
    try {
      await assertPlatformFeature(database, "registrationsOpen");
    } catch (error) {
      if (error instanceof TRPCError && error.code === "FORBIDDEN") {
        throw emailError("REGISTRATION_CLOSED");
      }
      throw emailError("UNAVAILABLE");
    }
  };
}

const assertEmailRegistrationsOpen = createEmailRegistrationGate(getDb);

/** Never derive link destinations from Host or any forwarding host header. */
function emailRedirectOrigin(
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

function providerRedirectPath(
  path: string,
  origin: string | undefined,
  returnPath: string,
): string {
  return origin
    ? `${path}?${new URLSearchParams({ redirect_to: origin + returnPath })}`
    : path;
}

async function providerFailure(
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

async function rejectProviderResponse(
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

function parseClient(value: unknown): EmailClient {
  if (value !== "web" && value !== "native")
    throw emailError("REQUEST_NOT_ACCEPTED");
  return value;
}
function parseDeliveryBody(body: unknown): EmailDeliveryRequestBody {
  const object = exactBody(body, ["email", "client"]);
  const email = normalizeEmail(object?.email);
  if (!object || !email) throw emailError("REQUEST_NOT_ACCEPTED");
  return { email, client: parseClient(object.client) };
}
function requireNewPassword(value: unknown): string {
  const password = passwordFrom(value);
  if (!password || password.length < EMAIL_AUTH_MIN_PASSWORD_LENGTH)
    throw emailError("WEAK_PASSWORD");
  return password;
}
function parseResetBody(body: unknown): PasswordResetCompleteBody {
  const object = exactBody(body, ["accessToken", "password", "client"]);
  const accessToken = object?.accessToken;
  if (
    !object ||
    typeof accessToken !== "string" ||
    accessToken.length < 16 ||
    accessToken.length > EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH ||
    /[\s\u0000-\u001f\u007f]/.test(accessToken)
  ) {
    throw emailError("RESET_LINK_INVALID");
  }
  return {
    accessToken,
    password: requireNewPassword(object.password),
    client: parseClient(object.client),
  };
}
function parseChangeBody(body: unknown): PasswordChangeBody {
  const object = exactBody(body, [
    "email",
    "currentPassword",
    "newPassword",
    "client",
  ]);
  const email = normalizeEmail(object?.email);
  const currentPassword = passwordFrom(object?.currentPassword);
  if (!object || !email || !currentPassword)
    throw emailError("INVALID_CREDENTIALS");
  return {
    email,
    currentPassword,
    newPassword: requireNewPassword(object.newPassword),
    client: parseClient(object.client),
  };
}

async function requestSupabaseDelivery(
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

async function validateResetToken(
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

async function updateProviderPassword(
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

async function logoutProviderGlobally(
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

async function revokeUpdatedAccount(
  sdkServer: EmailAuthSdk,
  resolveOpenId: () => Promise<string | null>,
): Promise<boolean> {
  try {
    const openId = await resolveOpenId();
    if (openId) await sdkServer.revokeAllSessions(openId);
    return true;
  } catch {
    return false;
  }
}

function clientAddress(req: Request): string {
  const address = req.ip || req.socket.remoteAddress || "unknown";
  return address.slice(0, 128);
}

export type EmailAuthAdmissionKeys = {
  accountKey: string;
  networkKey: string;
};

function digestAdmissionValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function emailAdmissionKeys(
  req: Request,
  email: string,
): EmailAuthAdmissionKeys {
  return {
    // Do not retain an email address or source address as a map key. Account
    // and network budgets are intentionally independent so address rotation
    // cannot bypass an account limit, and email rotation cannot bypass an
    // abusive network limit.
    accountKey: digestAdmissionValue(email),
    networkKey: digestAdmissionValue(clientAddress(req)),
  };
}

/** Legacy single-key helper retained for direct test callers. */
function throttleKey(req: Request, email: string): string {
  const keys = emailAdmissionKeys(req, email);
  return `${keys.networkKey}:${keys.accountKey}`;
}

type ThrottleEntry = { startedAt: number; attempts: number };

export type EmailAuthAdmission = {
  checkAndRecordAdmission(keys: EmailAuthAdmissionKeys, now: number): boolean;
};

export type EmailAuthThrottleLimits = {
  accountLimit: number;
  networkLimit: number;
  globalLimit: number;
  maxEntries: number;
};

const defaultThrottleLimits: EmailAuthThrottleLimits = {
  accountLimit: EMAIL_AUTH_ACCOUNT_THROTTLE_LIMIT,
  networkLimit: EMAIL_AUTH_NETWORK_THROTTLE_LIMIT,
  globalLimit: EMAIL_AUTH_GLOBAL_THROTTLE_LIMIT,
  maxEntries: EMAIL_AUTH_THROTTLE_MAX_ENTRIES,
};

/**
 * Finite process-local admission control. It never evicts an active budget to
 * make room for a new key: capacity is a fail-closed rejection. This is a
 * defense-in-depth gate only; enabled multi-instance deployments still require
 * independently configured provider/edge and shared distributed controls.
 */
export class EmailAuthThrottle {
  private readonly accountEntries = new Map<string, ThrottleEntry>();
  private readonly networkEntries = new Map<string, ThrottleEntry>();
  private globalStartedAt = 0;
  private globalAttempts = 0;
  private readonly limits: EmailAuthThrottleLimits;

  constructor(limits: Partial<EmailAuthThrottleLimits> = {}) {
    this.limits = { ...defaultThrottleLimits, ...limits };
  }

  private pruneExpired(entries: Map<string, ThrottleEntry>, now: number): void {
    for (const [storedKey, entry] of entries) {
      if (now - entry.startedAt >= EMAIL_AUTH_THROTTLE_WINDOW_MS) {
        entries.delete(storedKey);
      }
    }
  }

  private resetExpiredGlobalBudget(now: number): void {
    if (
      this.globalAttempts > 0 &&
      now - this.globalStartedAt >= EMAIL_AUTH_THROTTLE_WINDOW_MS
    ) {
      this.globalStartedAt = 0;
      this.globalAttempts = 0;
    }
  }

  checkAndRecordAdmission(keys: EmailAuthAdmissionKeys, now: number): boolean {
    if (
      !Number.isFinite(now) ||
      !keys.accountKey ||
      !keys.networkKey ||
      this.limits.accountLimit < 1 ||
      this.limits.networkLimit < 1 ||
      this.limits.globalLimit < 1 ||
      this.limits.maxEntries < 1
    ) {
      return false;
    }
    this.pruneExpired(this.accountEntries, now);
    this.pruneExpired(this.networkEntries, now);
    this.resetExpiredGlobalBudget(now);

    const account = this.accountEntries.get(keys.accountKey);
    const network = this.networkEntries.get(keys.networkKey);
    const requiresAccountEntry = !account;
    const requiresNetworkEntry = !network;
    if (
      (account?.attempts ?? 0) >= this.limits.accountLimit ||
      (network?.attempts ?? 0) >= this.limits.networkLimit ||
      this.globalAttempts >= this.limits.globalLimit ||
      (requiresAccountEntry &&
        this.accountEntries.size >= this.limits.maxEntries) ||
      (requiresNetworkEntry &&
        this.networkEntries.size >= this.limits.maxEntries)
    ) {
      return false;
    }

    if (requiresAccountEntry) {
      this.accountEntries.set(keys.accountKey, { startedAt: now, attempts: 0 });
    }
    if (requiresNetworkEntry) {
      this.networkEntries.set(keys.networkKey, { startedAt: now, attempts: 0 });
    }
    this.accountEntries.get(keys.accountKey)!.attempts += 1;
    this.networkEntries.get(keys.networkKey)!.attempts += 1;
    if (this.globalAttempts === 0) this.globalStartedAt = now;
    this.globalAttempts += 1;
    return true;
  }

  /** Compatibility for callers that have only one test key. */
  checkAndRecord(key: string, now: number): boolean {
    return this.checkAndRecordAdmission(
      { accountKey: key, networkKey: key },
      now,
    );
  }

  size(): number {
    return Math.max(this.accountEntries.size, this.networkEntries.size);
  }
}

function sendFailure(res: ExpressResponse, error: unknown): void {
  if (res.destroyed) return;
  const routeError =
    error instanceof EmailAuthRouteError
      ? error
      : error instanceof EmailIdentityLinkRequiredError
        ? emailError("LINK_REQUIRED")
        : error instanceof ProviderCredentialError
          ? emailError("INVALID_CREDENTIALS")
          : error instanceof EmailIdentityUnavailableError ||
              error instanceof ProviderTransportError
            ? emailError("UNAVAILABLE")
            : emailError("UNAVAILABLE");
  res
    .status(routeError.status)
    .setHeader("Cache-Control", "no-store")
    .json({ error: routeError.publicMessage, code: routeError.code });
}

function setOwnBrowserSession(
  req: Request,
  res: ExpressResponse,
  sessionToken: string,
): void {
  if (!setSessionCookie(req, res, sessionToken, APPLICATION_SESSION_TTL_MS)) {
    throw emailError("REQUEST_NOT_ACCEPTED");
  }
}

async function issueOwnSession(
  sdkServer: EmailAuthSdk,
  identity: LinkedEmailIdentity,
  authenticatedAt: number,
): Promise<string> {
  return sdkServer.createSessionToken(identity.openId, {
    name: identity.name ?? "",
    userId: identity.userId,
    expiresInMs: APPLICATION_SESSION_TTL_MS,
    authenticatedAt,
  });
}

function providerRequestLifetime(req: Request, res: ExpressResponse) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const onClose = () => {
    // Request 'close' also fires after a normal complete upload. Only an abort
    // or an unfinished outgoing response indicates loss of this caller.
    if (!res.writableEnded) abort();
  };
  req.once("aborted", abort);
  res.once("close", onClose);
  if (req.aborted || res.destroyed) abort();
  return {
    signal: controller.signal,
    dispose() {
      req.removeListener("aborted", abort);
      res.removeListener("close", onClose);
    },
  };
}

/**
 * Registers only the additive email/password REST interface. Parent-owned index
 * wiring installs `express.json({ limit: EMAIL_AUTH_JSON_BODY_LIMIT })` before
 * the general parser, then invokes this function after its OAuth routes.
 */
export function registerEmailAuthRoutes(
  app: Express,
  dependencies: EmailAuthRouteDependencies = {},
): void {
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const identityStore = dependencies.identityStore ?? emailIdentityStore;
  const sdkServer = dependencies.sdkServer ?? sdk;
  const now = dependencies.now ?? Date.now;
  const throttle = dependencies.throttle ?? new EmailAuthThrottle();
  const environment = dependencies.environment ?? process.env;

  app.get(EMAIL_AUTH_ROUTES.status, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const status = await getEmailAuthStatus({
        fetchImpl,
        identityStore,
        now,
        environment,
        signal: lifetime.signal,
      });
      requireProviderContinuation(lifetime.signal);
      res.setHeader("Cache-Control", "no-store");
      res.json(status);
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });

  app.post(EMAIL_AUTH_ROUTES.signIn, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      const credentials = parseCredentialBody(req.body, true);
      enforceBrowserOrNativeRequest(req, credentials.client!);
      if (credentials.client === "web" && !canIssueSessionCookie(req)) {
        throw emailError("REQUEST_NOT_ACCEPTED");
      }
      if (
        !throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, credentials.email),
          now(),
        )
      ) {
        throw emailError("RATE_LIMITED");
      }
      const authenticatedAt = now();
      const verified = await authenticateSupabasePassword(
        fetchImpl,
        config,
        credentials.email,
        credentials.password,
        lifetime.signal,
      );
      requireProviderContinuation(lifetime.signal);
      const linked = await identityStore.resolveForSignIn(
        identityOnly(verified),
      );
      requireProviderContinuation(lifetime.signal);
      const sessionToken = await issueOwnSession(
        sdkServer,
        linked,
        authenticatedAt,
      );
      requireProviderContinuation(lifetime.signal);
      res.setHeader("Cache-Control", "no-store");
      if (credentials.client === "web") {
        setOwnBrowserSession(req, res, sessionToken);
        res.json({ success: true });
        return;
      }
      res.json({ success: true, sessionToken });
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });

  app.post(EMAIL_AUTH_ROUTES.signUp, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      // Preserve the original browser contract while admitting explicit native
      // clients through the same metadata/origin checks used by sign-in.
      const hasClient =
        !!req.body && Object.prototype.hasOwnProperty.call(req.body, "client");
      const credentials = parseCredentialBody(req.body, hasClient);
      enforceBrowserOrNativeRequest(req, credentials.client ?? "web");
      if (
        !throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, credentials.email),
          now(),
        )
      ) {
        throw emailError("RATE_LIMITED");
      }
      await (
        dependencies.assertRegistrationsOpen ?? assertEmailRegistrationsOpen
      )();
      requireProviderContinuation(lifetime.signal);
      await requestSupabaseSignup(
        fetchImpl,
        config,
        credentials.email,
        credentials.password,
        lifetime.signal,
        emailRedirectOrigin(req, credentials.client ?? "web", environment),
      );
      requireProviderContinuation(lifetime.signal);
      res.setHeader("Cache-Control", "no-store");
      res.json({ success: true, confirmationRequired: true });
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });

  app.post(EMAIL_AUTH_ROUTES.connect, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      const credentials = parseCredentialBody(req.body, true);
      enforceBrowserOrNativeRequest(req, credentials.client!);
      if (credentials.client === "web" && !canIssueSessionCookie(req)) {
        throw emailError("REQUEST_NOT_ACCEPTED");
      }
      if (
        !throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, credentials.email),
          now(),
        )
      ) {
        throw emailError("RATE_LIMITED");
      }

      // The existing Circles actor is derived solely from the durable SDK session,
      // never a request-body user ID or a provider JWT presented by the caller.
      let actor: AuthenticatedActor;
      try {
        actor = await sdkServer.authenticateRequest(req);
      } catch {
        throw emailError("NOT_AUTHENTICATED");
      }
      if (!Number.isSafeInteger(actor.id) || actor.id < 1 || actor.isCron) {
        throw emailError("NOT_AUTHENTICATED");
      }

      requireProviderContinuation(lifetime.signal);
      const authenticatedAt = now();
      const verified = await authenticateSupabasePassword(
        fetchImpl,
        config,
        credentials.email,
        credentials.password,
        lifetime.signal,
      );
      requireProviderContinuation(lifetime.signal);
      const linked = await identityStore.linkToExistingUser(
        identityOnly(verified),
        actor.id,
      );
      requireProviderContinuation(lifetime.signal);
      if (linked.userId !== actor.id || linked.openId !== actor.openId) {
        throw new EmailIdentityLinkRequiredError();
      }
      const sessionToken = await issueOwnSession(
        sdkServer,
        linked,
        authenticatedAt,
      );
      requireProviderContinuation(lifetime.signal);
      res.setHeader("Cache-Control", "no-store");
      if (credentials.client === "web") {
        setOwnBrowserSession(req, res, sessionToken);
        res.json({ success: true });
        return;
      }
      res.json({ success: true, sessionToken });
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });
  for (const [route, providerPath, signup, returnPath] of [
    [
      EMAIL_AUTH_ROUTES.resendConfirmation,
      "/auth/v1/resend",
      true,
      EMAIL_AUTH_RETURN_PATHS.confirmed,
    ],
    [
      EMAIL_AUTH_ROUTES.requestPasswordReset,
      "/auth/v1/recover",
      false,
      EMAIL_AUTH_RETURN_PATHS.reset,
    ],
  ] as const) {
    app.post(route, async (req, res) => {
      const lifetime = providerRequestLifetime(req, res);
      try {
        const config = configuredEmailAuth(environment);
        if (!config) throw emailError("UNAVAILABLE");
        const body = parseDeliveryBody(req.body);
        enforceBrowserOrNativeRequest(req, body.client);
        if (
          !throttle.checkAndRecordAdmission(
            emailAdmissionKeys(req, body.email),
            now(),
          )
        )
          throw emailError("RATE_LIMITED");
        await requestSupabaseDelivery(
          fetchImpl,
          config,
          providerRedirectPath(
            providerPath,
            emailRedirectOrigin(req, body.client, environment),
            returnPath,
          ),
          body.email,
          signup,
          lifetime.signal,
        );
        requireProviderContinuation(lifetime.signal);
        const result: EmailDeliveryRequestResult = {
          success: true,
          delivery: "requested",
        };
        res.setHeader("Cache-Control", "no-store");
        res.json(result);
      } catch (error) {
        sendFailure(res, error);
      } finally {
        lifetime.dispose();
      }
    });
  }

  app.post(EMAIL_AUTH_ROUTES.completePasswordReset, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      const body = parseResetBody(req.body);
      enforceBrowserOrNativeRequest(req, body.client);
      if (
        !throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, body.accessToken),
          now(),
        )
      )
        throw emailError("RATE_LIMITED");
      const verified = await validateResetToken(
        fetchImpl,
        config,
        body.accessToken,
        lifetime.signal,
      );
      await updateProviderPassword(
        fetchImpl,
        config,
        body.accessToken,
        body.password,
        lifetime.signal,
        true,
      );
      // Commit provider password FIRST, then revoke. In-flight old-password
      // sign-ins retain their pre-check createdAt and fail watermark admission.
      await logoutProviderGlobally(
        fetchImpl,
        config,
        body.accessToken,
        lifetime.signal,
      );
      const sessionsRevoked = await revokeUpdatedAccount(
        sdkServer,
        async () =>
          (await identityStore.findLinkedUserBySubject(verified.subject))
            ?.openId ?? null,
      );
      const result: PasswordUpdateResult = {
        success: true,
        signInRequired: true,
        sessionsRevoked,
      };
      if (body.client === "web") clearAcceptedSessionCookies(req, res);
      if (!res.destroyed) {
        res.setHeader("Cache-Control", "no-store");
        res.json(result);
      }
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });

  app.post(EMAIL_AUTH_ROUTES.changePassword, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      const body = parseChangeBody(req.body);
      enforceBrowserOrNativeRequest(req, body.client);
      let actor: AuthenticatedActor;
      try {
        actor = await sdkServer.authenticateRequest(req);
      } catch {
        throw emailError("NOT_AUTHENTICATED");
      }
      if (!Number.isSafeInteger(actor.id) || actor.id < 1 || actor.isCron)
        throw emailError("NOT_AUTHENTICATED");
      if (
        !throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, `user:${actor.id}`),
          now(),
        )
      )
        throw emailError("RATE_LIMITED");
      const subjects = await identityStore.listSubjectsForUser(actor.id);
      if (subjects.length === 0) throw emailError("EMAIL_NOT_LINKED");
      if (body.newPassword === body.currentPassword)
        throw emailError("SAME_PASSWORD");
      const verified = await authenticateSupabasePassword(
        fetchImpl,
        config,
        body.email,
        body.currentPassword,
        lifetime.signal,
      );
      if (!subjects.includes(verified.subject))
        throw emailError("INVALID_CREDENTIALS");
      await updateProviderPassword(
        fetchImpl,
        config,
        verified.accessToken,
        body.newPassword,
        lifetime.signal,
        false,
      );
      await logoutProviderGlobally(
        fetchImpl,
        config,
        verified.accessToken,
        lifetime.signal,
      );
      const sessionsRevoked = await revokeUpdatedAccount(
        sdkServer,
        async () => actor.openId,
      );
      if (body.client === "web") clearAcceptedSessionCookies(req, res);
      const result: PasswordUpdateResult = {
        success: true,
        signInRequired: true,
        sessionsRevoked,
      };
      if (!res.destroyed) {
        res.setHeader("Cache-Control", "no-store");
        res.json(result);
      }
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });
}

export const emailAuthInternals = {
  configuredEmailAuth,
  enforceBrowserOrNativeRequest,
  normalizeEmail,
  passwordFrom,
  parseCredentialBody,
  authenticateSupabasePassword,
  requestSupabaseSignup,
  providerEmailAvailability,
  requestSupabaseDelivery,
  validateResetToken,
  updateProviderPassword,
  emailAdmissionKeys,
  throttleKey,
};
