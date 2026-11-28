import { Buffer } from "node:buffer";
import {
  parseStorageObjectOrigins,
  isValidTrustedProxyConfiguration,
} from "./sec27-security-configuration.mjs";

/*
 * The environment contract and its validator live in server code so the API can enforce them at
 * boot (see assertBootEnvironment) and scripts/check-env.mjs reuses the exact same rules for the
 * operator CLI. Nothing here logs or returns environment values, only variable names.
 */

/**
 * The explicit environment contract for this starter. Keep this list synchronized with every
 * process.env consumer below; --template checks the source files rather than guessing from docs.
 */
export const ENVIRONMENT_CONTRACT = Object.freeze({
  runtime: Object.freeze({
    required: Object.freeze([
      "CIRCLES_APP_ID",
      "CIRCLES_SESSION_SECRET",
      "CIRCLES_EMAIL_AUTH_ENABLED",
      "SUPABASE_AUTH_URL",
      "SUPABASE_AUTH_PUBLISHABLE_KEY",
      "SUPABASE_DATABASE_URL",
      "CIRCLES_STORAGE_URL",
      "CIRCLES_STORAGE_SECRET",
      "EXPO_PUBLIC_API_BASE_URL",
    ]),
    trustedFrontendOrigins: Object.freeze([
      "EXPO_PACKAGER_PROXY_URL",
      "EXPO_WEB_PREVIEW_URL",
      "FRONTEND_ORIGIN",
      "WEB_ORIGIN",
      "EXPO_PUBLIC_WEB_URL",
      "PUBLIC_URL",
    ]),
    productionLive: Object.freeze(["TURN_SERVER_URLS", "TURN_SHARED_SECRET"]),
    // Owner-issued config-plane authority, never public or required for ordinary runtime/CI.
    // Missing key or approved deletion plugin keeps reclamation charged and unavailable.
    optionalServerSecrets: Object.freeze(["CIRCLES_STORAGE_OPERATOR_KEY"]),
  }),
  platformManaged: Object.freeze(["NODE_ENV", "PORT", "EXPO_OS"]),
  sourceNames: Object.freeze([
    "API_BASE_URL",
    "API_ORIGIN",
    "CIRCLES_STORAGE_BUCKET",
    "CIRCLES_STORAGE_SECRET",
    "CIRCLES_STORAGE_URL",
    "CIRCLES_OWNER_NOTIFY_TOKEN",
    "CIRCLES_OWNER_NOTIFY_URL",
    "CIRCLES_EMAIL_AUTH_ENABLED",
    "CIRCLES_EMAIL_REDIRECT_ORIGIN",
    "CIRCLES_PLATFORM_SETTINGS_ENABLED",
    "CIRCLES_PRIVATE_MEDIA_STORE",
    "CIRCLES_STORAGE_OBJECT_ORIGINS",
    "CIRCLES_STORAGE_OPERATOR_KEY",
    "CIRCLES_TRUSTED_PROXY_CIDRS",
    "CIRCLES_WEB_OUTPUT",
    "DATABASE_URL",
    "SUPABASE_AUTH_URL",
    "SUPABASE_POOLER_HOST",
    "EXPO_PUBLIC_SUPABASE_AUTH_URL",
    "SUPABASE_AUTH_PUBLISHABLE_KEY",
    "SUPABASE_DATABASE_URL",
    "EXPO_PACKAGER_PROXY_URL",
    "EXPO_PUBLIC_API_BASE_URL",
    "EXPO_PUBLIC_APP_ID",
    "EXPO_PUBLIC_OAUTH_PORTAL_URL",
    "EXPO_PUBLIC_OAUTH_SERVER_URL",
    "EXPO_PUBLIC_OWNER_NAME",
    "EXPO_PUBLIC_OWNER_OPEN_ID",
    "EXPO_PUBLIC_WEB_URL",
    "EXPO_WEB_PREVIEW_URL",
    "FRONTEND_ORIGIN",
    "JWT_SECRET",
    "CIRCLES_SESSION_SECRET",
    "CIRCLES_OAUTH_API_URL",
    "CIRCLES_OAUTH_PORTAL_URL",
    "CIRCLES_APP_ID",
    "OAUTH_CALLBACK_ORIGIN",
    "OAUTH_PORTAL_URL",
    "OAUTH_SERVER_URL",
    "OWNER_NAME",
    "OWNER_OPEN_ID",
    "PUBLIC_URL",
    "TURN_SERVER_URLS",
    "TURN_SHARED_SECRET",
    "VITE_APP_ID",
    "VITE_OAUTH_PORTAL_URL",
    "WEB_ORIGIN",
  ]),
  templateKeys: Object.freeze([
    "API_BASE_URL",
    "API_ORIGIN",
    "CIRCLES_STORAGE_BUCKET",
    "CIRCLES_STORAGE_SECRET",
    "CIRCLES_STORAGE_URL",
    "CIRCLES_OWNER_NOTIFY_TOKEN",
    "CIRCLES_OWNER_NOTIFY_URL",
    "CIRCLES_EMAIL_AUTH_ENABLED",
    "CIRCLES_EMAIL_REDIRECT_ORIGIN",
    "CIRCLES_PLATFORM_SETTINGS_ENABLED",
    "CIRCLES_PRIVATE_MEDIA_STORE",
    "CIRCLES_STORAGE_OBJECT_ORIGINS",
    "CIRCLES_STORAGE_OPERATOR_KEY",
    "CIRCLES_TRUSTED_PROXY_CIDRS",
    "CIRCLES_WEB_OUTPUT",
    "DATABASE_URL",
    "SUPABASE_AUTH_URL",
    "SUPABASE_POOLER_HOST",
    "EXPO_PUBLIC_SUPABASE_AUTH_URL",
    "SUPABASE_AUTH_PUBLISHABLE_KEY",
    "SUPABASE_DATABASE_URL",
    "EXPO_PACKAGER_PROXY_URL",
    "EXPO_PUBLIC_API_BASE_URL",
    "EXPO_PUBLIC_APP_ID",
    "EXPO_PUBLIC_OAUTH_PORTAL_URL",
    "EXPO_PUBLIC_OAUTH_SERVER_URL",
    "EXPO_PUBLIC_OWNER_NAME",
    "EXPO_PUBLIC_OWNER_OPEN_ID",
    "EXPO_PUBLIC_WEB_URL",
    "EXPO_WEB_PREVIEW_URL",
    "FRONTEND_ORIGIN",
    "JWT_SECRET",
    "CIRCLES_SESSION_SECRET",
    "CIRCLES_OAUTH_API_URL",
    "CIRCLES_OAUTH_PORTAL_URL",
    "CIRCLES_APP_ID",
    "OAUTH_CALLBACK_ORIGIN",
    "OAUTH_PORTAL_URL",
    "OAUTH_SERVER_URL",
    "OWNER_NAME",
    "OWNER_OPEN_ID",
    "PUBLIC_URL",
    "TURN_SERVER_URLS",
    "TURN_SHARED_SECRET",
    "VITE_APP_ID",
    "VITE_OAUTH_PORTAL_URL",
    "WEB_ORIGIN",
  ]),
});

const PUBLIC_URL_KEYS = new Set([
  "CIRCLES_EMAIL_REDIRECT_ORIGIN",
  "API_BASE_URL",
  "API_ORIGIN",
  "EXPO_PACKAGER_PROXY_URL",
  "EXPO_PUBLIC_API_BASE_URL",
  "EXPO_PUBLIC_OAUTH_PORTAL_URL",
  "EXPO_PUBLIC_OAUTH_SERVER_URL",
  "EXPO_PUBLIC_WEB_URL",
  "EXPO_WEB_PREVIEW_URL",
  "FRONTEND_ORIGIN",
  "CIRCLES_OAUTH_API_URL",
  "CIRCLES_OAUTH_PORTAL_URL",
  "OAUTH_CALLBACK_ORIGIN",
  "OAUTH_PORTAL_URL",
  "OAUTH_SERVER_URL",
  "PUBLIC_URL",
  "VITE_OAUTH_PORTAL_URL",
  "WEB_ORIGIN",
]);

const ORIGIN_ONLY_KEYS = new Set([
  "CIRCLES_EMAIL_REDIRECT_ORIGIN",
  "API_BASE_URL",
  "API_ORIGIN",
  "EXPO_PACKAGER_PROXY_URL",
  "EXPO_PUBLIC_API_BASE_URL",
  "EXPO_PUBLIC_WEB_URL",
  "EXPO_WEB_PREVIEW_URL",
  "FRONTEND_ORIGIN",
  "OAUTH_CALLBACK_ORIGIN",
  "PUBLIC_URL",
  "WEB_ORIGIN",
]);

function hasValue(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function issue(name, reason) {
  return { name, reason };
}

function isSafeHttpUrl(value, originOnly) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    if (!originOnly) return true;
    return url.origin === value;
  } catch {
    return false;
  }
}

function validatePublicUrls(env) {
  const errors = [];
  for (const name of PUBLIC_URL_KEYS) {
    const value = env[name];
    if (!hasValue(value)) continue;
    if (name === "CIRCLES_OAUTH_API_URL" || name === "OAUTH_SERVER_URL") {
      try {
        const url = new URL(value);
        if (
          value.trim() !== value ||
          value.length > 2048 ||
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          url.pathname !== "/" ||
          url.search ||
          url.hash
        ) {
          errors.push(
            issue(
              name,
              "must be a canonical credential-free HTTPS provider origin",
            ),
          );
        }
      } catch {
        errors.push(
          issue(
            name,
            "must be a canonical credential-free HTTPS provider origin",
          ),
        );
      }
      continue;
    }
    if (
      !isSafeHttpUrl(
        name === "CIRCLES_EMAIL_REDIRECT_ORIGIN" ? value : value.trim(),
        ORIGIN_ONLY_KEYS.has(name),
      )
    ) {
      errors.push(issue(name, "must be an HTTP(S) URL without credentials"));
    }
  }
  return errors;
}

/**
 * Validates the selected environment mode without logging or returning any environment values.
 * Runtime mode checks the canonical OAuth/media contract. CI mode deliberately never requires
 * database, storage, OAuth, or signing credentials. Boot mode is what the API process itself
 * enforces before listening (see validateBootEnvironment).
 * @param {Record<string, string | undefined>} env
 * @param {"runtime" | "ci" | "boot"} mode
 */
export function validateEnvironment(env = process.env, mode = "runtime") {
  if (!new Set(["runtime", "ci", "boot"]).has(mode)) {
    throw new Error("mode must be runtime, ci or boot");
  }
  if (mode === "boot") return validateBootEnvironment(env);

  const errors = validatePublicUrls(env);
  const warnings = [];

  if (
    hasValue(env.CIRCLES_STORAGE_OBJECT_ORIGINS) &&
    !parseStorageObjectOrigins(env.CIRCLES_STORAGE_OBJECT_ORIGINS)
  ) {
    errors.push(
      issue(
        "CIRCLES_STORAGE_OBJECT_ORIGINS",
        "must contain one to four distinct public HTTPS root origins",
      ),
    );
  }
  if (!isValidTrustedProxyConfiguration(env.CIRCLES_TRUSTED_PROXY_CIDRS)) {
    errors.push(
      issue(
        "CIRCLES_TRUSTED_PROXY_CIDRS",
        "must contain one to four canonical narrow non-loopback CIDRs",
      ),
    );
  }
  if (hasValue(env.CIRCLES_OAUTH_API_URL) && hasValue(env.OAUTH_SERVER_URL)) {
    try {
      if (
        new URL(env.CIRCLES_OAUTH_API_URL).origin !==
        new URL(env.OAUTH_SERVER_URL).origin
      ) {
        errors.push(
          issue(
            "OAUTH_SERVER_URL",
            "must not select a different provider from the canonical platform configuration",
          ),
        );
      }
    } catch {
      // Malformed URLs already have value-free errors above.
    }
  }
  if (
    env.NODE_ENV === "production" &&
    !hasValue(env.CIRCLES_OAUTH_API_URL) &&
    hasValue(env.OAUTH_SERVER_URL)
  ) {
    errors.push(
      issue(
        "CIRCLES_OAUTH_API_URL",
        "is required for production provider trust; a legacy-only alias is insufficient",
      ),
    );
  }

  if (mode === "runtime") {
    for (const name of ENVIRONMENT_CONTRACT.runtime.required) {
      if (!hasValue(env[name]))
        errors.push(issue(name, "is required at runtime"));
    }

    if (env.NODE_ENV === "production") {
      for (const name of ENVIRONMENT_CONTRACT.runtime.productionLive) {
        if (!hasValue(env[name]))
          errors.push(
            issue(name, "is required for production live operations"),
          );
      }
      if (
        hasValue(env.TURN_SHARED_SECRET) &&
        Buffer.byteLength(env.TURN_SHARED_SECRET, "utf8") < 32
      ) {
        errors.push(
          issue("TURN_SHARED_SECRET", "must contain at least 32 bytes"),
        );
      }
    }

    const signingSecret = env.CIRCLES_SESSION_SECRET;
    if (hasValue(signingSecret) && Array.from(signingSecret).length < 32) {
      errors.push(
        issue(
          "CIRCLES_SESSION_SECRET",
          "must contain at least 32 Unicode characters",
        ),
      );
    }

    if (hasValue(env.DATABASE_URL)) {
      try {
        const legacySource = new URL(env.DATABASE_URL);
        if (!["mysql:", "mysql2:"].includes(legacySource.protocol)) {
          errors.push(
            issue(
              "DATABASE_URL",
              "is reserved for a read-only MySQL migration or rollback source",
            ),
          );
        }
      } catch {
        errors.push(
          issue("DATABASE_URL", "must be a MySQL connection URL when supplied"),
        );
      }
    }

    const configuredFrontendOrigin =
      ENVIRONMENT_CONTRACT.runtime.trustedFrontendOrigins.some((name) =>
        hasValue(env[name]),
      );
    if (!configuredFrontendOrigin) {
      warnings.push(
        issue(
          "EXPO_PACKAGER_PROXY_URL",
          "or another documented trusted frontend origin is needed for OAuth on Expo Web",
        ),
      );
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}


/**
 * Variables the API cannot run safely without. Missing any of them in production refuses boot.
 * Media storage (CIRCLES_STORAGE_*), live relay (TURN_*) and the client build URL
 * (EXPO_PUBLIC_API_BASE_URL) are deliberately not here: those features degrade on their own and
 * /api/ready reports them (mediaUploadReady / liveReady false, HTTP 503), which is what the
 * container-validation workflow asserts for a storage-less container. Refusing boot for them
 * would hide that readiness signal behind a crash loop.
 */
export const BOOT_REQUIRED = Object.freeze([
  "CIRCLES_APP_ID",
  "CIRCLES_SESSION_SECRET",
  "CIRCLES_EMAIL_AUTH_ENABLED",
  "SUPABASE_AUTH_URL",
  "SUPABASE_AUTH_PUBLISHABLE_KEY",
  "SUPABASE_DATABASE_URL",
]);

/**
 * Boot-time check. Only production is enforced (fail closed); development and test always pass
 * so local servers and test graphs are unaffected. Shape checks reuse the CI rules (they never
 * require credentials) plus the runtime rules that would make a running server unsafe.
 * @param {Record<string, string | undefined>} env
 */
export function validateBootEnvironment(env = process.env) {
  if (env.NODE_ENV !== "production") {
    return { ok: true, errors: [], warnings: [] };
  }
  const { errors, warnings } = validateEnvironment(env, "ci");
  for (const name of BOOT_REQUIRED) {
    if (!hasValue(env[name])) errors.push(issue(name, "is required at boot"));
  }
  const signingSecret = env.CIRCLES_SESSION_SECRET;
  if (hasValue(signingSecret) && Array.from(signingSecret).length < 32) {
    errors.push(
      issue(
        "CIRCLES_SESSION_SECRET",
        "must contain at least 32 Unicode characters",
      ),
    );
  }
  if (
    hasValue(env.TURN_SHARED_SECRET) &&
    Buffer.byteLength(env.TURN_SHARED_SECRET, "utf8") < 32
  ) {
    errors.push(issue("TURN_SHARED_SECRET", "must contain at least 32 bytes"));
  }
  if (hasValue(env.DATABASE_URL)) {
    errors.push(
      issue(
        "DATABASE_URL",
        "is reserved for a read-only MySQL migration source and must not be set on the API",
      ),
    );
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Throws (names only, never values) when production boot configuration is unsafe.
 * @param {Record<string, string | undefined>} env
 */
export function assertBootEnvironment(env = process.env) {
  const result = validateBootEnvironment(env);
  if (!result.ok) {
    const names = [...new Set(result.errors.map((entry) => entry.name))];
    const error = new Error(
      `Production environment is incomplete or invalid: ${names.join(", ")}`,
    );
    error.name = "BootEnvironmentError";
    throw error;
  }
}
