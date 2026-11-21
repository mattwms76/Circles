import { randomBytes } from "node:crypto";
import {
  APPLICATION_SESSION_TTL_MS,
  AXIOS_TIMEOUT_MS,
} from "../../shared/const.js";
import { ForbiddenError } from "../../shared/_core/errors.js";
import { create as createAxios, type AxiosInstance } from "axios";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import { SignJWT, compactVerify, jwtVerify } from "jose";
import type { User } from "../../drizzle/schema";
import * as db from "../db";
import { logWarning, errorKind } from "../log";
import {
  AuthInfrastructureError,
  isAuthInfrastructureError,
} from "./auth-errors";
import { LAST_SIGNED_IN_REFRESH_MS } from "../../shared/limits";
import {
  applicationSessionStore,
  type ApplicationSessionBinding,
  type ApplicationSessionStore,
} from "./application-sessions";
import { assertCanonicalOAuthProviderConfiguration, ENV } from "./env";
import {
  LEGACY_APPLICATION_SESSION_COOKIE_NAME,
  currentSessionCookie,
} from "./cookies";
import type {
  ExchangeTokenRequest,
  ExchangeTokenResponse,
  GetUserInfoResponse,
  GetUserInfoWithJwtRequest,
  GetUserInfoWithJwtResponse,
} from "./types/manusTypes";
// Utility function
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

export type SessionPayload = {
  openId: string;
  appId: string;
  name: string;
  /** Optional for legacy sessions; email sessions bind the original numeric actor. */
  userId?: number;
};

type VerifiedApplicationSession = SessionPayload & ApplicationSessionBinding;

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

const EXCHANGE_TOKEN_PATH = `/webdev.v1.WebDevAuthPublicService/ExchangeToken`;
const GET_USER_INFO_PATH = `/webdev.v1.WebDevAuthPublicService/GetUserInfo`;
const GET_USER_INFO_WITH_JWT_PATH = `/webdev.v1.WebDevAuthPublicService/GetUserInfoWithJwt`;
const MAX_OAUTH_RESPONSE_BYTES = 64 * 1024;
const MAX_OAUTH_ACCESS_TOKEN_LENGTH = 8_192;
const MAX_OAUTH_OPEN_ID_LENGTH = 512;
const MAX_OAUTH_NAME_LENGTH = 512;
const MAX_OAUTH_EMAIL_LENGTH = 320;
const MAX_OAUTH_PLATFORM_LENGTH = 64;
const MAX_OAUTH_PLATFORMS = 12;

type OAuthAccessTokenResponse = Pick<ExchangeTokenResponse, "accessToken">;
type ProviderRecord = Record<string, unknown>;
type ParsedUserInfo = GetUserInfoResponse & { platforms?: string[] };
type ParsedUserInfoWithJwt = GetUserInfoWithJwtResponse & {
  platforms?: string[];
};

class OAuthProviderResponseError extends Error {
  constructor() {
    super("OAuth provider response was not accepted");
    this.name = "OAuthProviderResponseError";
  }
}

function asProviderRecord(value: unknown): ProviderRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new OAuthProviderResponseError();
  }
  return value as ProviderRecord;
}

function boundedProviderString(
  value: unknown,
  maximum: number,
  allowEmpty = false,
): string {
  if (
    typeof value !== "string" ||
    value.length > maximum ||
    (!allowEmpty && value.length === 0) ||
    /[\u0000-\u001F\u007F]/.test(value)
  ) {
    throw new OAuthProviderResponseError();
  }
  return value;
}

function boundedOptionalProviderString(
  value: unknown,
  maximum: number,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return boundedProviderString(value, maximum, true);
}

function boundedProviderPlatforms(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_OAUTH_PLATFORMS) {
    throw new OAuthProviderResponseError();
  }
  return value.map((platform) =>
    boundedProviderString(platform, MAX_OAUTH_PLATFORM_LENGTH),
  );
}

function parseExchangeTokenResponse(value: unknown): OAuthAccessTokenResponse {
  const record = asProviderRecord(value);
  // `idToken` is intentionally not parsed or treated as a signed OIDC token:
  // this platform response is opaque, and the back-channel user-info endpoint
  // remains the authority for the provider identity used by Circles.
  return {
    accessToken: boundedProviderString(
      record.accessToken,
      MAX_OAUTH_ACCESS_TOKEN_LENGTH,
    ),
  };
}

function parseProviderUserInfo(value: unknown): ParsedUserInfo {
  const record = asProviderRecord(value);
  const projectId = boundedOptionalProviderString(
    record.projectId,
    MAX_OAUTH_OPEN_ID_LENGTH,
  );
  if (projectId && projectId !== ENV.appId) {
    throw new OAuthProviderResponseError();
  }
  const email = boundedOptionalProviderString(
    record.email,
    MAX_OAUTH_EMAIL_LENGTH,
  );
  const platform = boundedOptionalProviderString(
    record.platform,
    MAX_OAUTH_PLATFORM_LENGTH,
  );
  const loginMethod = boundedOptionalProviderString(
    record.loginMethod,
    MAX_OAUTH_PLATFORM_LENGTH,
  );
  const platforms = boundedProviderPlatforms(record.platforms);
  return {
    openId: boundedProviderString(record.openId, MAX_OAUTH_OPEN_ID_LENGTH),
    projectId: projectId ?? ENV.appId,
    name:
      boundedOptionalProviderString(record.name, MAX_OAUTH_NAME_LENGTH) ?? "",
    ...(email !== undefined ? { email } : {}),
    ...(platform !== undefined ? { platform } : {}),
    ...(loginMethod !== undefined ? { loginMethod } : {}),
    ...(platforms !== undefined ? { platforms } : {}),
  };
}

function parseProviderUserInfoWithJwt(value: unknown): ParsedUserInfoWithJwt {
  const parsed = parseProviderUserInfo(value);
  const record = asProviderRecord(value);
  const taskUid = boundedOptionalProviderString(
    record.taskUid,
    MAX_OAUTH_OPEN_ID_LENGTH,
  );
  return {
    ...parsed,
    ...(taskUid !== undefined ? { taskUid } : {}),
  };
}

class OAuthService {
  constructor(private client: AxiosInstance) {
    // Configuration is checked lazily at the request boundary so disabled or
    // synthetic test startup never performs a provider request. Invalid runtime
    // configuration still cannot create an HTTP request or local session.
  }

  private decodeState(state: string): string {
    // Manus state is base64 JSON ({ redirectUri, nonce }). The nonce is verified
    // by the callback route before this exchange; the OAuth API needs only the
    // redirect URI. Retain legacy base64 redirect-only state decoding for any
    // in-flight pre-hardening login started before this deployment.
    const decoded = Buffer.from(state, "base64").toString("utf8");
    try {
      const value: unknown = JSON.parse(decoded);
      if (
        value &&
        typeof value === "object" &&
        typeof (value as Record<string, unknown>).redirectUri === "string"
      ) {
        return (value as { redirectUri: string }).redirectUri;
      }
    } catch {
      // Legacy state was the redirect URI itself, not JSON.
    }
    if (!decoded) throw new Error("Invalid OAuth state");
    return decoded;
  }

  async getTokenByCode(
    code: string,
    state: string,
  ): Promise<OAuthAccessTokenResponse> {
    assertCanonicalOAuthProviderConfiguration();
    const payload: ExchangeTokenRequest = {
      clientId: ENV.appId,
      grantType: "authorization_code",
      code,
      redirectUri: this.decodeState(state),
    };

    const { data } = await this.client.post<unknown>(
      EXCHANGE_TOKEN_PATH,
      payload,
    );

    return parseExchangeTokenResponse(data);
  }

  async getUserInfoByToken(
    token: OAuthAccessTokenResponse,
  ): Promise<ParsedUserInfo> {
    assertCanonicalOAuthProviderConfiguration();
    const { data } = await this.client.post<unknown>(GET_USER_INFO_PATH, {
      accessToken: token.accessToken,
    });

    return parseProviderUserInfo(data);
  }
}

export const createOAuthHttpClient = (): AxiosInstance =>
  createAxios({
    baseURL: ENV.oAuthServerUrl || undefined,
    timeout: AXIOS_TIMEOUT_MS,
    maxRedirects: 0,
    maxContentLength: MAX_OAUTH_RESPONSE_BYTES,
    maxBodyLength: MAX_OAUTH_RESPONSE_BYTES,
    responseType: "json",
    validateStatus: (status) => status >= 200 && status < 300,
  });

export class SDKServer {
  private readonly client: AxiosInstance;
  private readonly oauthService: OAuthService;

  constructor(
    client: AxiosInstance = createOAuthHttpClient(),
    private readonly sessionStore: ApplicationSessionStore = applicationSessionStore,
  ) {
    this.client = client;
    this.oauthService = new OAuthService(this.client);
  }

  private deriveLoginMethod(
    platforms: unknown,
    fallback: string | null | undefined,
  ): string | null {
    if (fallback && fallback.length > 0) return fallback;
    if (!Array.isArray(platforms) || platforms.length === 0) return null;
    const set = new Set<string>(
      platforms.filter((p): p is string => typeof p === "string"),
    );
    if (set.has("REGISTERED_PLATFORM_EMAIL")) return "email";
    if (set.has("REGISTERED_PLATFORM_GOOGLE")) return "google";
    if (set.has("REGISTERED_PLATFORM_APPLE")) return "apple";
    if (
      set.has("REGISTERED_PLATFORM_MICROSOFT") ||
      set.has("REGISTERED_PLATFORM_AZURE")
    )
      return "microsoft";
    if (set.has("REGISTERED_PLATFORM_GITHUB")) return "github";
    const first = Array.from(set)[0];
    return first ? first.toLowerCase() : null;
  }

  /**
   * Exchange OAuth authorization code for access token
   * @example
   * const tokenResponse = await sdk.exchangeCodeForToken(code, state);
   */
  async exchangeCodeForToken(
    code: string,
    state: string,
  ): Promise<OAuthAccessTokenResponse> {
    return this.oauthService.getTokenByCode(code, state);
  }

  /**
   * Get user information using access token
   * @example
   * const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);
   */
  async getUserInfo(accessToken: string): Promise<GetUserInfoResponse> {
    const data = await this.oauthService.getUserInfoByToken({
      accessToken,
    });
    // The provider may also send a `platforms` list that the declared type omits.
    const info: GetUserInfoResponse & { platforms?: unknown } = data;
    const loginMethod = this.deriveLoginMethod(
      info.platforms,
      info.platform ?? null,
    );
    return { ...info, platform: loginMethod, loginMethod };
  }

  private getSessionSecret() {
    const secret = ENV.cookieSecret;
    return new TextEncoder().encode(secret);
  }

  /**
   * Create a session token for a Manus user openId
   * @example
   * const sessionToken = await sdk.createSessionToken(userInfo.openId);
   */
  async createSessionToken(
    openId: string,
    options: {
      expiresInMs?: number;
      name?: string;
      userId?: number;
      authenticatedAt?: number;
    } = {},
  ): Promise<string> {
    return this.signSession(
      {
        openId,
        appId: ENV.appId,
        name: options.name || "",
        ...(options.userId !== undefined ? { userId: options.userId } : {}),
      },
      options,
    );
  }

  async signSession(
    payload: SessionPayload,
    options: { expiresInMs?: number; authenticatedAt?: number } = {},
  ): Promise<string> {
    const issuedAt = Date.now();
    const authenticatedAt = options.authenticatedAt ?? issuedAt;
    if (
      !Number.isFinite(authenticatedAt) ||
      authenticatedAt > issuedAt ||
      issuedAt - authenticatedAt > 120_000
    ) {
      throw new Error(
        "Application session authentication time was not accepted",
      );
    }
    const requestedLifetime = options.expiresInMs ?? APPLICATION_SESSION_TTL_MS;
    if (!Number.isFinite(requestedLifetime) || requestedLifetime <= 0) {
      throw new Error("Application session lifetime must be positive");
    }
    if (
      payload.userId !== undefined &&
      (!Number.isSafeInteger(payload.userId) || payload.userId <= 0)
    ) {
      throw new Error(
        "Application session actor binding must be a positive integer",
      );
    }
    const expiresInMs = Math.min(requestedLifetime, APPLICATION_SESSION_TTL_MS);
    const expirationSeconds = Math.floor((issuedAt + expiresInMs) / 1000);
    const sessionId = randomBytes(32).toString("base64url");
    const secretKey = this.getSessionSecret();

    // This nested proof can only revoke this exact session. Native clients can
    // preserve it offline without retaining application authority after purge.
    const logoutCredential = await new SignJWT({
      openId: payload.openId,
      appId: payload.appId,
      name: "",
      tokenUse: "logout-only",
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuedAt(Math.floor(issuedAt / 1000))
      .setJti(sessionId)
      .setExpirationTime(expirationSeconds)
      .sign(secretKey);

    const token = await new SignJWT({
      openId: payload.openId,
      appId: payload.appId,
      name: payload.name,
      logoutCredential,
      ...(payload.userId !== undefined ? { userId: payload.userId } : {}),
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuedAt(Math.floor(issuedAt / 1000))
      .setJti(sessionId)
      .setExpirationTime(expirationSeconds)
      .sign(secretKey);
    // A token is returned only after durable authority exists. If the store is
    // absent (including before its migration), login fails rather than issuing
    // another self-contained, non-revocable credential.
    await this.sessionStore.create({
      sessionId,
      openId: payload.openId,
      appId: payload.appId,
      createdAt: new Date(authenticatedAt),
      expiresAt: new Date(expirationSeconds * 1000),
    });
    return token;
  }

  private async verifySignedSession(
    token: string | undefined | null,
  ): Promise<VerifiedApplicationSession | null> {
    if (!token) return null;
    try {
      const secretKey = this.getSessionSecret();
      const { payload } = await jwtVerify(token, secretKey, {
        algorithms: ["HS256"],
      });
      // Logout proofs are never application credentials, even before revocation.
      if (payload.tokenUse !== undefined) return null;
      const { openId, appId, name, jti, userId } = payload as Record<
        string,
        unknown
      >;

      if (
        !isNonEmptyString(openId) ||
        !isNonEmptyString(appId) ||
        typeof name !== "string" ||
        !isNonEmptyString(jti) ||
        !SESSION_ID_PATTERN.test(jti)
      ) {
        return null;
      }

      if (
        userId !== undefined &&
        (typeof userId !== "number" ||
          !Number.isSafeInteger(userId) ||
          userId <= 0)
      ) {
        return null;
      }
      if (appId !== ENV.appId) {
        return null;
      }

      return {
        openId,
        appId,
        name,
        sessionId: jti,
        ...(typeof userId === "number" ? { userId } : {}),
      };
    } catch {
      return null;
    }
  }

  async verifySession(
    cookieValue: string | undefined | null,
  ): Promise<SessionPayload | null> {
    const session = await this.verifySignedSession(cookieValue);
    if (!session) {
      console.warn("[Auth] Session verification failed");
      return null;
    }

    try {
      const persisted = await this.sessionStore.findActive(session, new Date());
      if (
        !persisted ||
        persisted.sessionId !== session.sessionId ||
        persisted.openId !== session.openId ||
        persisted.appId !== session.appId ||
        persisted.revokedAt !== null ||
        persisted.expiresAt <= new Date()
      ) {
        console.warn("[Auth] Session is inactive");
        return null;
      }
      return {
        openId: session.openId,
        appId: session.appId,
        name: session.name,
        ...(session.userId !== undefined ? { userId: session.userId } : {}),
      };
    } catch {
      // A database error or a missing pre-cutover table must never restore JWT-only
      // authority, and must not look like "signed out" either: surface it as an
      // infrastructure failure so callers answer 503 instead of anonymous.
      console.warn("[Auth] Persistent session validation unavailable");
      throw new AuthInfrastructureError();
    }
  }

  /**
   * Logout-only verification deliberately ignores expiry/active status. It
   * proves the exact signed app/session binding, not access to any user/resource.
   * Revocation still requires a successful durable store statement, including
   * for missing, expired or already-revoked rows. No JWT-only app admission.
   */
  async verifyLogoutCredential(
    token: string | undefined | null,
  ): Promise<ApplicationSessionBinding | null> {
    if (!token || token.length > 16_384) return null;
    try {
      const verified = await compactVerify(token, this.getSessionSecret(), {
        algorithms: ["HS256"],
      });
      const payload = JSON.parse(new TextDecoder().decode(verified.payload));
      if (
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload) ||
        (payload.tokenUse !== undefined &&
          payload.tokenUse !== "logout-only") ||
        !isNonEmptyString(payload.openId) ||
        payload.appId !== ENV.appId ||
        typeof payload.name !== "string" ||
        typeof payload.jti !== "string" ||
        !SESSION_ID_PATTERN.test(payload.jti) ||
        !Number.isSafeInteger(payload.iat) ||
        !Number.isSafeInteger(payload.exp) ||
        payload.exp < payload.iat ||
        payload.exp - payload.iat > APPLICATION_SESSION_TTL_MS / 1000 ||
        payload.iat > Math.floor(Date.now() / 1000) + 60 ||
        (payload.nbf !== undefined && payload.nbf > Date.now() / 1000)
      ) {
        return null;
      }
      return {
        sessionId: payload.jti,
        openId: payload.openId,
        appId: payload.appId,
      };
    } catch {
      return null;
    }
  }

  /** Revokes each distinct valid app credential presented on a logout request. */
  async revokeRequestSessions(req: Request): Promise<void> {
    const authHeader = req.headers.authorization || req.headers.Authorization;
    const bearer =
      typeof authHeader === "string" && authHeader.startsWith("Bearer ")
        ? authHeader.slice("Bearer ".length).trim()
        : undefined;
    const parsedCookies = req.headers.cookie
      ? parseCookieHeader(req.headers.cookie)
      : {};
    const candidates = [
      bearer,
      // The generic pre-cutover cookie is logout-only compatibility input: a
      // valid value must be revoked when presented, but never authenticates.
      parsedCookies[LEGACY_APPLICATION_SESSION_COOKIE_NAME],
      currentSessionCookie(req),
    ];

    const seen = new Set<string>();
    for (const candidate of candidates) {
      if (!candidate || seen.has(candidate)) continue;
      seen.add(candidate);
      const session = await this.verifyLogoutCredential(candidate);
      if (session) await this.sessionStore.revoke(session, new Date());
    }
  }

  /** Account-wide durable revocation always uses this server's current app id. */
  async revokeAllSessions(openId: string): Promise<void> {
    await this.sessionStore.revokeAll({ openId, appId: ENV.appId }, new Date());
  }

  async getUserInfoWithJwt(
    jwtToken: string,
  ): Promise<GetUserInfoWithJwtResponse> {
    assertCanonicalOAuthProviderConfiguration();
    boundedProviderString(jwtToken, MAX_OAUTH_ACCESS_TOKEN_LENGTH);
    const payload: GetUserInfoWithJwtRequest = {
      jwtToken,
      projectId: ENV.appId,
    };

    const { data } = await this.client.post<unknown>(
      GET_USER_INFO_WITH_JWT_PATH,
      payload,
    );

    const parsed = parseProviderUserInfoWithJwt(data);

    const loginMethod = this.deriveLoginMethod(
      parsed.platforms,
      parsed.platform ?? null,
    );
    return {
      ...parsed,
      platform: loginMethod,
      loginMethod,
    };
  }

  async authenticateRequest(req: Request): Promise<AuthenticatedUser> {
    // Regular authentication flow
    const authHeader = req.headers.authorization || req.headers.Authorization;
    let token: string | undefined;
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice("Bearer ".length).trim();
    }

    // HTTPS accepts only the host-prefixed session cookie. The distinct local
    // development name is available only on a direct loopback HTTP request.
    const sessionCookie = token || currentSessionCookie(req);
    const session = await this.verifySession(sessionCookie);

    if (!session) {
      throw ForbiddenError("Invalid session cookie");
    }

    if (session.openId.startsWith(CRON_OPEN_ID_PREFIX)) {
      const userInfo = await this.getUserInfoWithJwt(sessionCookie ?? "");
      const taskUid = userInfo.taskUid ?? null;
      if (!taskUid) {
        throw ForbiddenError("Cron session missing task_uid");
      }
      return buildCronUser(userInfo);
    }

    const sessionUserId = session.openId;
    const signedInAt = new Date();
    let user = await db.getUserByOpenId(sessionUserId);

    if (session.userId !== undefined && (!user || user.id !== session.userId)) {
      throw ForbiddenError("Session actor binding is no longer valid");
    }
    // If user not in DB, sync from OAuth server automatically
    if (!user) {
      try {
        const userInfo = await this.getUserInfoWithJwt(sessionCookie ?? "");
        // A legacy signed session has no numeric actor claim, so its verified
        // openId remains the authority for fallback rehydration. Do not let an
        // inconsistent provider response select a different local identity.
        if (
          !isNonEmptyString(userInfo.openId) ||
          userInfo.openId !== session.openId
        ) {
          throw new Error("Provider identity does not match signed session");
        }
        await db.upsertUser({
          openId: session.openId,
          name: userInfo.name || null,
          email: userInfo.email ?? null,
          loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
          lastSignedIn: signedInAt,
        });
        user = await db.getUserByOpenId(session.openId);
      } catch (error) {
        console.error("[Auth] Failed to sync user from OAuth");
        if (isAuthInfrastructureError(error))
          throw new AuthInfrastructureError();
        throw ForbiddenError("Failed to sync user info");
      }
    }

    if (!user) {
      throw ForbiddenError("User not found");
    }

    // Refresh "last signed in" at most once per interval instead of writing on every
    // request: it is a display/analytics value, and the write used to be one of four
    // database round trips in front of every authenticated call.
    const lastSeen = user.lastSignedIn?.getTime() ?? 0;
    if (signedInAt.getTime() - lastSeen >= LAST_SIGNED_IN_REFRESH_MS) {
      try {
        await db.upsertUser({
          openId: user.openId,
          lastSignedIn: signedInAt,
        });
      } catch (error) {
        // The identity is already established; a missed refresh must not fail the request.
        logWarning("auth.last_signed_in_refresh_failed", {
          kind: errorKind(error),
        });
      }
    }

    return user;
  }
}

const CRON_OPEN_ID_PREFIX = "cron_";

/** Result of `sdk.authenticateRequest`. Cron callbacks set `isCron=true` and `taskUid`; see `/home/ubuntu/skills/webdev-periodic-updates/SKILL.md`. */
export type AuthenticatedUser = User & {
  taskUid?: string;
  isCron?: boolean;
};

function buildCronUser(
  userInfo: GetUserInfoWithJwtResponse,
): AuthenticatedUser {
  const now = new Date();
  return {
    id: -1,
    openId: userInfo.openId,
    name: userInfo.name || "Manus Scheduled Task",
    email: null,
    loginMethod: null,
    role: "user",
    createdAt: now,
    updatedAt: now,
    lastSignedIn: now,
    taskUid: userInfo.taskUid ?? undefined,
    isCron: true,
  } as AuthenticatedUser;
}

export const sdk = new SDKServer();
