import {
  normalizeOAuthContinuation,
  type OAuthContinuation,
} from "../../lib/auth-oauth";
import { parseCookie as parseCookieHeader } from "cookie";
import type { Request, Response } from "express";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isCirclesNativeOAuthRedirectUri } from "../../shared/oauth-redirect-contract.js";
import { getSessionCookieOptions, isSecureRequest } from "./cookies";
import { isLoopbackApiHost } from "./cors";
import { ENV } from "./env";
import {
  configuredFrontendOrigins,
  parseExactFrontendOrigin,
} from "./frontend-origins";

export const OAUTH_STATE_COOKIE = "circles_oauth_state";
export const OAUTH_CONTINUATION_COOKIE = "circles_oauth_continuation";
const OAUTH_CALLBACK_PATH = "/api/oauth/callback";
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

type OAuthStatePayload = {
  redirectUri: string;
  nonce: string;
};

export type PendingOAuthState = OAuthStatePayload & {
  state: string;
  frontendOrigin: string;
  expiresAt: number;
};

type NativePendingOAuthState = OAuthStatePayload & {
  state: string;
  expiresAt: number;
};

export type OAuthStateCookie = {
  state: string;
  cookieBinding: string;
  expiresAt: number;
};

type OAuthContinuationCookie = {
  state: string;
  continuation: OAuthContinuation;
  expiresAt: number;
};

export function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

export function constantTimeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export function randomValue(): string {
  return randomBytes(32).toString("base64url");
}

/** Encodes the the previous platform OAuth wire state: base64 JSON containing redirectUri and nonce. */
export function encodeOAuthState({
  redirectUri,
  nonce,
}: OAuthStatePayload): string {
  return Buffer.from(JSON.stringify({ redirectUri, nonce }), "utf8").toString(
    "base64",
  );
}

/** Parses only canonical base64 the previous platform OAuth state values. */
export function decodeOAuthState(state: string): OAuthStatePayload | null {
  if (
    state.length === 0 ||
    state.length > 8_192 ||
    state.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(state)
  ) {
    return null;
  }

  try {
    const decoded = Buffer.from(state, "base64");
    if (decoded.toString("base64") !== state) return null;
    const value: unknown = JSON.parse(decoded.toString("utf8"));
    if (
      !value ||
      typeof value !== "object" ||
      typeof (value as Record<string, unknown>).redirectUri !== "string" ||
      typeof (value as Record<string, unknown>).nonce !== "string"
    ) {
      return null;
    }

    const { redirectUri, nonce } = value as OAuthStatePayload;
    if (
      redirectUri.length === 0 ||
      redirectUri.length > 2_048 ||
      !/^[A-Za-z0-9_-]{32,128}$/.test(nonce)
    ) {
      return null;
    }
    return { redirectUri, nonce };
  } catch {
    return null;
  }
}

/** Validates an exact, unexpired state/nonce binding before a code is exchanged. */
export function validateOAuthState(
  state: string,
  pending: PendingOAuthState | NativePendingOAuthState,
  now = Date.now(),
): boolean {
  if (pending.expiresAt <= now || !constantTimeEqual(state, pending.state))
    return false;
  const received = decodeOAuthState(state);
  return (
    received !== null &&
    constantTimeEqual(received.nonce, pending.nonce) &&
    constantTimeEqual(received.redirectUri, pending.redirectUri)
  );
}

function normalizeConfiguredCallbackOrigin(
  value: string | undefined,
): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.pathname !== "/" && url.pathname !== "")
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/** True only for the actual origin supplied by the app when it is configured for this project. */
export function isTrustedFrontendOrigin(
  frontendOrigin: string,
  configuredOrigins: Iterable<string> = configuredFrontendOrigins(),
): boolean {
  const origin = parseExactFrontendOrigin(frontendOrigin);
  return origin !== null && new Set(configuredOrigins).has(origin);
}

function configuredCallbackOrigins(): Set<string> {
  const explicit = [
    process.env.OAUTH_CALLBACK_ORIGIN,
    process.env.API_ORIGIN,
    process.env.API_BASE_URL,
    process.env.EXPO_PUBLIC_API_BASE_URL,
  ]
    .map(normalizeConfiguredCallbackOrigin)
    .filter((origin): origin is string => origin !== null);

  for (const frontendUrl of [
    process.env.EXPO_PACKAGER_PROXY_URL,
    process.env.EXPO_WEB_PREVIEW_URL,
  ]) {
    const origin = normalizeConfiguredCallbackOrigin(frontendUrl);
    if (!origin) continue;
    const url = new URL(origin);
    if (url.hostname.startsWith("8081-")) {
      url.hostname = url.hostname.replace(/^8081-/, "3000-");
      explicit.push(url.origin);
    } else if (
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.port === "8081"
    ) {
      url.port = "3000";
      explicit.push(url.origin);
    }
  }

  return new Set(explicit);
}

export function isConfiguredNativeServerCallback(redirectUri: string): boolean {
  try {
    const url = new URL(redirectUri);
    return (
      (url.protocol === "https:" ||
        (url.protocol === "http:" && isLoopbackApiHost(url.hostname))) &&
      configuredCallbackOrigins().has(url.origin) &&
      redirectUri === `${url.origin}${OAUTH_CALLBACK_PATH}`
    );
  } catch {
    return false;
  }
}

export function nativeServerCallbackUri(): string {
  // Only operator-injected backend origins (including the existing derived
  // local proxy origin) can receive a provider code. Never infer one from Host,
  // forwarded headers, query parameters, or a caller-selected custom scheme.
  for (const origin of configuredCallbackOrigins()) {
    const callback = `${origin}${OAUTH_CALLBACK_PATH}`;
    if (isConfiguredNativeServerCallback(callback)) return callback;
  }
  throw new Error("OAuth callback configuration is unavailable");
}

export function canUseNativeOAuthTransport(req: Request): boolean {
  return (
    isSecureRequest(req) ||
    (!req.headers["x-forwarded-proto"] &&
      req.protocol === "http" &&
      isLoopbackApiHost(req.hostname) &&
      isLoopbackApiHost(req.socket.remoteAddress ?? ""))
  );
}

export function isTrustedWebCallbackRedirect(
  redirectUri: string,
  frontendOrigin: string,
): boolean {
  try {
    const url = new URL(redirectUri);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password ||
      url.pathname !== OAUTH_CALLBACK_PATH ||
      url.search ||
      url.hash
    ) {
      return false;
    }
    return (
      url.origin === frontendOrigin ||
      configuredCallbackOrigins().has(url.origin)
    );
  } catch {
    return false;
  }
}

/** Allows only the deployment-owned Circles AuthSession callback. */
export function isSafeNativeRedirectUri(redirectUri: string): boolean {
  return isCirclesNativeOAuthRedirectUri(redirectUri);
}

export function issueState(
  redirectUri: string,
): OAuthStatePayload & { state: string } {
  const nonce = randomValue();
  return {
    redirectUri,
    nonce,
    state: encodeOAuthState({ redirectUri, nonce }),
  };
}

export function requireOAuthConfig(): { portalUrl: string; appId: string } {
  const portalUrl =
    process.env.CIRCLES_OAUTH_PORTAL_URL ?? process.env.OAUTH_PORTAL_URL ?? "";
  const appId = ENV.appId;
  const portal = new URL(portalUrl);
  if (portal.protocol !== "https:" || !appId) {
    throw new Error("OAuth configuration is unavailable");
  }
  return { portalUrl: portalUrl.replace(/\/$/, ""), appId };
}

export function buildAuthorizationUrl(
  redirectUri: string,
  state: string,
): string {
  const { portalUrl, appId } = requireOAuthConfig();
  const url = new URL(`${portalUrl}/app-auth`);
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("responseType", "code");
  return url.toString();
}

export function isAllowedOAuthContinuation(
  value: string | undefined,
): value is OAuthContinuation {
  return normalizeOAuthContinuation(value) !== null;
}

export function signPendingState(pending: OAuthStateCookie): string {
  if (!ENV.cookieSecret)
    throw new Error("OAuth session signing is unavailable");
  const payload = Buffer.from(JSON.stringify(pending), "utf8").toString(
    "base64url",
  );
  const signature = createHmac("sha256", ENV.cookieSecret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function readPendingState(req: Request): OAuthStateCookie | null {
  if (!ENV.cookieSecret || !req.headers.cookie) return null;
  const raw = parseCookieHeader(req.headers.cookie)[OAUTH_STATE_COOKIE];
  if (!raw) return null;
  const [payload, signature, ...extra] = raw.split(".");
  if (!payload || !signature || extra.length > 0) return null;
  const expected = createHmac("sha256", ENV.cookieSecret)
    .update(payload)
    .digest("base64url");
  if (!constantTimeEqual(signature, expected)) return null;
  try {
    const value: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (
      !value ||
      typeof value !== "object" ||
      typeof (value as Record<string, unknown>).state !== "string" ||
      typeof (value as Record<string, unknown>).cookieBinding !== "string" ||
      typeof (value as Record<string, unknown>).expiresAt !== "number"
    ) {
      return null;
    }
    const pending = value as OAuthStateCookie;
    if (
      pending.expiresAt <= Date.now() ||
      !/^[A-Za-z0-9_-]{32,128}$/.test(pending.cookieBinding) ||
      decodeOAuthState(pending.state) === null
    ) {
      return null;
    }
    return pending;
  } catch {
    return null;
  }
}

export function oauthStateCookieOptions(req: Request) {
  const sessionOptions = getSessionCookieOptions(req);
  return {
    httpOnly: true,
    path: "/",
    sameSite: "lax" as const,
    secure: sessionOptions.secure,
  };
}

export function clearOAuthStateCookie(req: Request, res: Response) {
  res.clearCookie(OAUTH_STATE_COOKIE, oauthStateCookieOptions(req));
}

export function signOAuthContinuation(
  pending: OAuthContinuationCookie,
): string {
  if (!ENV.cookieSecret)
    throw new Error("OAuth session signing is unavailable");
  const payload = Buffer.from(JSON.stringify(pending), "utf8").toString(
    "base64url",
  );
  const signature = createHmac("sha256", ENV.cookieSecret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function readOAuthContinuation(
  req: Request,
): OAuthContinuationCookie | null {
  if (!ENV.cookieSecret || !req.headers.cookie) return null;
  const raw = parseCookieHeader(req.headers.cookie)[OAUTH_CONTINUATION_COOKIE];
  if (!raw) return null;
  const [payload, signature, ...extra] = raw.split(".");
  if (!payload || !signature || extra.length > 0) return null;
  const expected = createHmac("sha256", ENV.cookieSecret)
    .update(payload)
    .digest("base64url");
  if (!constantTimeEqual(signature, expected)) return null;
  try {
    const value: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (
      !value ||
      typeof value !== "object" ||
      typeof (value as Record<string, unknown>).state !== "string" ||
      typeof (value as Record<string, unknown>).continuation !== "string" ||
      typeof (value as Record<string, unknown>).expiresAt !== "number"
    ) {
      return null;
    }
    const pending = value as OAuthContinuationCookie;
    if (
      pending.expiresAt <= Date.now() ||
      !isAllowedOAuthContinuation(pending.continuation)
    ) {
      return null;
    }
    return pending;
  } catch {
    return null;
  }
}

export function clearOAuthContinuationCookie(req: Request, res: Response) {
  res.clearCookie(OAUTH_CONTINUATION_COOKIE, oauthStateCookieOptions(req));
}
