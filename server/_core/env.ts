import { randomBytes } from "node:crypto";
const MAX_OAUTH_PROVIDER_ORIGIN_LENGTH = 2_048;

/**
 * Normalizes only a credential-free, HTTPS, path-free OAuth provider origin.
 * A trailing slash represents the same origin and is normalized away; every
 * other path/query/fragment/credential variant is rejected rather than passed
 * through to an HTTP client.
 */
export function canonicalOAuthProviderOrigin(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_OAUTH_PROVIDER_ORIGIN_LENGTH ||
    value.trim() !== value
  ) {
    return null;
  }
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !url.hostname ||
      url.username ||
      url.password ||
      (url.pathname !== "/" && url.pathname !== "") ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Optional legacy token-exchange origin. Production sign-in does not use it.
 * Email/password through Supabase Auth is the supported login. A non-production
 * OAUTH_SERVER_URL alias is accepted only when the canonical variable is unset.
 */
export function configuredOAuthProviderOrigin(
  environment: NodeJS.ProcessEnv = process.env,
): string | null {
  const canonical = environment.CIRCLES_OAUTH_API_URL;
  const legacy = environment.OAUTH_SERVER_URL;

  if (canonical) {
    const origin = canonicalOAuthProviderOrigin(canonical);
    if (!origin) return null;
    if (legacy && canonicalOAuthProviderOrigin(legacy) !== origin) return null;
    return origin;
  }

  if (environment.NODE_ENV === "production" || !legacy) return null;
  return canonicalOAuthProviderOrigin(legacy);
}

/**
 * Startup callers may use this helper to turn an invalid/missing provider
 * configuration into a generic fail-closed startup error without logging it.
 * Email sign-in does not call this. It remains for the optional legacy exchange.
 */
export function assertCanonicalOAuthProviderConfiguration(): string {
  if (!ENV.oAuthServerUrl) {
    throw new Error("OAuth provider configuration is unavailable");
  }
  return ENV.oAuthServerUrl;
}

/**
 * The session signing secret. CIRCLES_SESSION_SECRET is the canonical name and the one a
 * buyer deployment sets; JWT_SECRET remains accepted only as a non-production legacy alias.
 *
 * Outside production an unset secret used to fall through to "", which makes an HS256 key
 * zero-length. jose rejects such a key, so that is a fail-closed auth break rather than a
 * forgeable token, but Preview and staging still should not be needlessly broken or weak.
 * Generate a per-process random secret instead: local development keeps working, sessions
 * invalidate on restart as any dev key should, and nothing ever signs with "". Production
 * returns "" and the startup assertion in server/_core/index.ts refuses to boot without the
 * canonical variable, so an unconfigured production process never reaches the signing path.
 */
function resolveCookieSecret(): string {
  const canonical = process.env.CIRCLES_SESSION_SECRET?.trim() ?? "";
  if (canonical.length > 0) return canonical;
  const legacy = process.env.JWT_SECRET?.trim() ?? "";
  if (legacy.length > 0) {
    return process.env.NODE_ENV === "production" ? "" : legacy;
  }
  if (process.env.NODE_ENV === "production") return "";
  return randomBytes(32).toString("base64url");
}

const STORAGE_BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;

export function configuredStorageBucket(
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const configured = environment.CIRCLES_STORAGE_BUCKET;
  if (configured === undefined || configured === "") return "circles-media";
  return STORAGE_BUCKET_PATTERN.test(configured) ? configured : "";
}

export const ENV = {
  appId:
    process.env.CIRCLES_APP_ID ??
    process.env.EXPO_PUBLIC_APP_ID ??
    process.env.VITE_APP_ID ??
    "",
  cookieSecret: resolveCookieSecret(),
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: configuredOAuthProviderOrigin(),
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  storageUrl: process.env.CIRCLES_STORAGE_URL ?? "",
  storageSecret: process.env.CIRCLES_STORAGE_SECRET ?? "",
  storageBucket: configuredStorageBucket(),
};
