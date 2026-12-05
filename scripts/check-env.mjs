#!/usr/bin/env node
import fs from "node:fs";
import { Buffer } from "node:buffer";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as configureDotenv } from "dotenv";
import {
  parseStorageObjectOrigins,
  isValidTrustedProxyConfiguration,
} from "../server/_core/sec27-security-configuration.mjs";

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(moduleDirectory, "..");

/**
 * Load only the local runtime file, never overriding platform-injected values.
 * @param {string} [directory]
 * @param {Record<string, string | undefined>} [environment]
 */
export function loadLocalEnvironment(
  directory = projectDirectory,
  environment = process.env,
) {
  const envPath = path.join(directory, ".env");
  if (!fs.existsSync(envPath)) return;
  const result = configureDotenv({
    path: envPath,
    processEnv: environment,
    override: false,
  });
  if (result.error) throw new Error("Unable to read the local .env file");
}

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
    // Preferred production media transport: all three or none.
    productionLiveSfu: Object.freeze([
      "LIVEKIT_URL",
      "LIVEKIT_API_KEY",
      "LIVEKIT_API_SECRET",
    ]),
    // Required P2P fallback relay when LiveKit is not configured: one pair.
    productionLive: Object.freeze(["TURN_SERVER_URLS", "TURN_SHARED_SECRET"]),
    productionLiveManagedTurn: Object.freeze([
      "CLOUDFLARE_TURN_KEY_ID",
      "CLOUDFLARE_TURN_KEY_API_TOKEN",
    ]),
    // Owner-issued config-plane authority, never public or required for ordinary runtime/CI.
    // Missing key or approved deletion plugin keeps reclamation charged and unavailable.
    optionalServerSecrets: Object.freeze(["CIRCLES_STORAGE_OPERATOR_KEY"]),
  }),
  platformManaged: Object.freeze(["NODE_ENV", "PORT", "EXPO_OS"]),
  sourceNames: Object.freeze([
    "CIRCLES_GOOGLE_AUTH_ENABLED",
    "CIRCLES_GOOGLE_CLIENT_ID",
    "CIRCLES_GOOGLE_CLIENT_SECRET",
    "CIRCLES_GOOGLE_CALLBACK_URI",
    "CIRCLES_GOOGLE_FRONTEND_ORIGIN",
    "CIRCLES_AGE_VERIFIER",
    "CIRCLES_AGE_VERIFIER_URL",
    "CIRCLES_AGE_VERIFIER_METHOD",
    "CIRCLES_AGE_VERIFIER_SECRET",

    "ANDROID_CERT_SHA256",
    "ANDROID_PACKAGE_NAME",
    "APPLE_BUNDLE_ID",
    "APPLE_TEAM_ID",
    "EXPO_PUBLIC_APP_LINK_HOST",
    "API_BASE_URL",
    "API_ORIGIN",
    "CIRCLES_REQUIRE_VERIFIED_AGE",
    "CIRCLES_MEDIA_ENCRYPTION_KEY",
    "CIRCLES_STORAGE_BUCKET",
    "CIRCLES_STORAGE_SECRET",
    "CIRCLES_STORAGE_URL",
    "CIRCLES_OWNER_NOTIFY_TOKEN",
    "CIRCLES_OWNER_NOTIFY_URL",
    "CIRCLES_EMAIL_AUTH_ENABLED",
    "CIRCLES_EMAIL_REDIRECT_ORIGIN",
    "CIRCLES_LIVE_RELEASE_ACCEPTED",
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
    "CLOUDFLARE_TURN_KEY_ID",
    "CLOUDFLARE_TURN_KEY_API_TOKEN",
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
    "LIVE_SFU_VIEWER_LIMIT",
    "VITE_APP_ID",
    "VITE_OAUTH_PORTAL_URL",
    "WEB_ORIGIN",
  ]),
  templateKeys: Object.freeze([
    "CIRCLES_GOOGLE_AUTH_ENABLED",
    "CIRCLES_GOOGLE_CLIENT_ID",
    "CIRCLES_GOOGLE_CLIENT_SECRET",
    "CIRCLES_GOOGLE_CALLBACK_URI",
    "CIRCLES_GOOGLE_FRONTEND_ORIGIN",
    "CIRCLES_AGE_VERIFIER",
    "CIRCLES_AGE_VERIFIER_URL",
    "CIRCLES_AGE_VERIFIER_METHOD",
    "CIRCLES_AGE_VERIFIER_SECRET",

    "ANDROID_CERT_SHA256",
    "ANDROID_PACKAGE_NAME",
    "APPLE_BUNDLE_ID",
    "APPLE_TEAM_ID",
    "EXPO_PUBLIC_APP_LINK_HOST",
    "API_BASE_URL",
    "API_ORIGIN",
    "CIRCLES_REQUIRE_VERIFIED_AGE",
    "CIRCLES_MEDIA_ENCRYPTION_KEY",
    "CIRCLES_STORAGE_BUCKET",
    "CIRCLES_STORAGE_SECRET",
    "CIRCLES_STORAGE_URL",
    "CIRCLES_OWNER_NOTIFY_TOKEN",
    "CIRCLES_OWNER_NOTIFY_URL",
    "CIRCLES_EMAIL_AUTH_ENABLED",
    "CIRCLES_EMAIL_REDIRECT_ORIGIN",
    "CIRCLES_LIVE_RELEASE_ACCEPTED",
    "CIRCLES_PLATFORM_SETTINGS_ENABLED",
    "CIRCLES_PRIVATE_MEDIA_STORE",
    "CIRCLES_PUSH_MESSAGE_PREVIEWS",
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
    "CLOUDFLARE_TURN_KEY_ID",
    "CLOUDFLARE_TURN_KEY_API_TOKEN",
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
    "LIVE_SFU_VIEWER_LIMIT",
    "VITE_APP_ID",
    "VITE_OAUTH_PORTAL_URL",
    "WEB_ORIGIN",
  ]),
});

/** Files that own the application environment contract; tests are intentionally excluded. */
export const ENV_REFERENCE_SOURCE_FILES = Object.freeze([
  "app.config.ts",
  "constants/oauth.ts",
  "drizzle.config.ts",
  "scripts/load-env.js",
  "scripts/preview-api-proxy.cjs",
  "server/age-space.ts",
  "server/age-verification.ts",
  "server/_core/google-provider.ts",
  "server/_core/google-auth.ts",
  "server/_core/app-links.mjs",
  "server/db.ts",
  "server/platform-settings.ts",
  "server/private-media-store.ts",
  "server/social-service.ts",
  "server/storage.ts",
  "server/turn-config.ts",
  "server/livekit-config.ts",
  "server/_core/cookies.ts",
  "server/_core/cors.ts",
  "server/_core/frontend-origins.ts",
  "server/_core/env.ts",
  "server/_core/email-auth.ts",
  "server/_core/email-auth-provider.ts",
  "server/_core/email-auth-input.ts",
  "server/_core/email-auth-errors.ts",
  "server/_core/email-auth-types.ts",
  "server/_core/index.ts",
  "server/_core/notification.ts",
  "server/_core/oauth.ts",
  "server/_core/oauth-state.ts",
  "server/_core/postgres-config.mjs",
  "server/_core/runtimeSecurity.ts",
]);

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
  "SUPABASE_AUTH_URL",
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
  "SUPABASE_AUTH_URL",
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
 * database, storage, OAuth, or signing credentials.
 * @param {Record<string, string | undefined>} env
 * @param {"runtime" | "ci"} mode
 */
export function validateEnvironment(env = process.env, mode = "runtime") {
  if (!new Set(["runtime", "ci"]).has(mode)) {
    throw new Error("mode must be runtime or ci");
  }

  const errors = validatePublicUrls(env);
  const warnings = [];
  if (
    hasValue(env.CIRCLES_EMAIL_AUTH_ENABLED) &&
    !["true", "false"].includes(env.CIRCLES_EMAIL_AUTH_ENABLED)
  ) {
    errors.push(
      issue("CIRCLES_EMAIL_AUTH_ENABLED", "must be exactly true or false"),
    );
  }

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
  if (
    env.CIRCLES_EMAIL_AUTH_ENABLED !== "true" &&
    hasValue(env.CIRCLES_OAUTH_API_URL) &&
    hasValue(env.OAUTH_SERVER_URL)
  ) {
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
    env.CIRCLES_EMAIL_AUTH_ENABLED !== "true" &&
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

    const emailAuthEnabled = env.CIRCLES_EMAIL_AUTH_ENABLED === "true";
    const production = env.NODE_ENV === "production";
    if (
      production &&
      hasValue(env.CIRCLES_EMAIL_AUTH_ENABLED) &&
      !emailAuthEnabled
    ) {
      errors.push(
        issue("CIRCLES_EMAIL_AUTH_ENABLED", "must be true in production"),
      );
    }
    const emailAuthRequired = emailAuthEnabled || production;
    const authModeRequired = emailAuthRequired
      ? ["SUPABASE_AUTH_URL", "SUPABASE_AUTH_PUBLISHABLE_KEY"]
      : ["CIRCLES_OAUTH_PORTAL_URL", "CIRCLES_OAUTH_API_URL"];
    for (const name of authModeRequired) {
      if (!hasValue(env[name])) {
        errors.push(
          issue(name, "is required for the selected authentication mode"),
        );
      }
    }
    if (
      emailAuthRequired &&
      hasValue(env.SUPABASE_AUTH_URL) &&
      !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(env.SUPABASE_AUTH_URL)
    ) {
      errors.push(
        issue(
          "SUPABASE_AUTH_URL",
          "must be a canonical Supabase project origin",
        ),
      );
    }
    if (
      emailAuthRequired &&
      hasValue(env.SUPABASE_AUTH_PUBLISHABLE_KEY) &&
      !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(
        env.SUPABASE_AUTH_PUBLISHABLE_KEY,
      )
    ) {
      errors.push(
        issue(
          "SUPABASE_AUTH_PUBLISHABLE_KEY",
          "must be a valid Supabase publishable key",
        ),
      );
    }

    const sfuNames = ENVIRONMENT_CONTRACT.runtime.productionLiveSfu;
    const sfuConfigured = sfuNames.filter((name) => hasValue(env[name]));
    if (sfuConfigured.length > 0 && sfuConfigured.length < sfuNames.length) {
      for (const name of sfuNames) {
        if (!hasValue(env[name]))
          errors.push(
            issue(
              name,
              "is required when any LiveKit SFU setting is configured",
            ),
          );
      }
    }
    if (hasValue(env.LIVEKIT_URL)) {
      let liveKitUrl = null;
      try {
        liveKitUrl = new URL(env.LIVEKIT_URL);
      } catch {
        // Reported below without echoing the value.
      }
      const loopback =
        liveKitUrl !== null &&
        ["localhost", "127.0.0.1", "[::1]"].includes(liveKitUrl.hostname);
      const secureUrl =
        liveKitUrl !== null &&
        (env.NODE_ENV === "production"
          ? liveKitUrl.protocol === "wss:" && !loopback
          : liveKitUrl.protocol === "wss:" ||
            (liveKitUrl.protocol === "ws:" && loopback));
      if (
        !secureUrl ||
        (liveKitUrl.pathname !== "/" && liveKitUrl.pathname !== "") ||
        liveKitUrl.username !== "" ||
        liveKitUrl.password !== "" ||
        liveKitUrl.search !== "" ||
        liveKitUrl.hash !== ""
      ) {
        errors.push(
          issue(
            "LIVEKIT_URL",
            "must be a credential-free, path-free wss: origin (ws: and loopback only outside production)",
          ),
        );
      }
    }
    if (
      hasValue(env.LIVE_SFU_VIEWER_LIMIT) &&
      !(
        /^[1-9]\d{0,3}$/.test(env.LIVE_SFU_VIEWER_LIMIT) &&
        Number(env.LIVE_SFU_VIEWER_LIMIT) <= 5000
      )
    ) {
      errors.push(
        issue("LIVE_SFU_VIEWER_LIMIT", "must be an integer from 1 to 5000"),
      );
    }
    const managedTurnNames =
      ENVIRONMENT_CONTRACT.runtime.productionLiveManagedTurn;
    const managedTurnConfigured = managedTurnNames.filter((name) =>
      hasValue(env[name]),
    );
    if (
      managedTurnConfigured.length > 0 &&
      managedTurnConfigured.length < managedTurnNames.length
    ) {
      for (const name of managedTurnNames) {
        if (!hasValue(env[name]))
          errors.push(
            issue(
              name,
              "is required when managed Cloudflare TURN is configured",
            ),
          );
      }
    }
    if (
      managedTurnConfigured.length > 0 &&
      ENVIRONMENT_CONTRACT.runtime.productionLive.some((name) =>
        hasValue(env[name]),
      )
    ) {
      errors.push(
        issue(
          "CLOUDFLARE_TURN_KEY_ID",
          "must not be combined with TURN_SERVER_URLS/TURN_SHARED_SECRET; choose one relay provider",
        ),
      );
    }

    if (env.NODE_ENV === "production") {
      if (
        hasValue(env.LIVEKIT_API_SECRET) &&
        Buffer.byteLength(env.LIVEKIT_API_SECRET, "utf8") < 32
      ) {
        errors.push(
          issue("LIVEKIT_API_SECRET", "must contain at least 32 bytes"),
        );
      }
      if (sfuConfigured.length === 0) {
        // Production prefers the SFU. Without it, Live keeps the small P2P
        // audience and must never silently fall back to STUN-only media.
        warnings.push(
          issue(
            "LIVEKIT_URL",
            "is not configured; production Live falls back to P2P (4 viewers). Configure LiveKit for SFU media",
          ),
        );
        if (managedTurnConfigured.length === 0) {
          for (const name of ENVIRONMENT_CONTRACT.runtime.productionLive) {
            if (!hasValue(env[name]))
              errors.push(
                issue(
                  name,
                  "is required for production P2P live operations (or configure CLOUDFLARE_TURN_KEY_ID/CLOUDFLARE_TURN_KEY_API_TOKEN, or LiveKit)",
                ),
              );
          }
        }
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

    if (
      hasValue(env.CIRCLES_LIVE_RELEASE_ACCEPTED) &&
      !["true", "false"].includes(env.CIRCLES_LIVE_RELEASE_ACCEPTED)
    ) {
      errors.push(
        issue("CIRCLES_LIVE_RELEASE_ACCEPTED", "must be exactly true or false"),
      );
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
 * Extract direct process.env access plus literal-name dynamic access. Some
 * helpers accept an injected `environment` for testability but default it to
 * process.env, so that explicit source-level access is part of the same
 * runtime contract.
 */
export function extractEnvironmentNames(sourceText) {
  const names = new Set();
  const direct = /\b(?:process\.env|env|environment)\.([A-Z][A-Z0-9_]*)\b/g;
  const literalBracket =
    /\b(?:process\.env|env|environment)\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g;
  let match;

  while ((match = direct.exec(sourceText))) names.add(match[1]);
  while ((match = literalBracket.exec(sourceText))) names.add(match[1]);

  // The source has a dynamic process.env[name] or injected environment[name]
  // access. Its allowed literal key set is declared beside it (typed union,
  // array, or mapping), so include those uppercase environment literals.
  if (
    /\b(?:process\.env|environment)\[\s*[A-Za-z_$][A-Za-z0-9_$]*\s*\]/.test(
      sourceText,
    )
  ) {
    const environmentLiteral = /["']([A-Z][A-Z0-9_]*_[A-Z0-9_]+)["']/g;
    while ((match = environmentLiteral.exec(sourceText))) names.add(match[1]);
  }

  return names;
}

export function parseEnvTemplateKeys(templateText) {
  const keys = new Set();
  for (const line of templateText.split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=/.exec(line);
    if (match) keys.add(match[1]);
  }
  return keys;
}

export function readEnvironmentReferenceSources(cwd = projectDirectory) {
  return ENV_REFERENCE_SOURCE_FILES.map((relativePath) => ({
    relativePath,
    text: fs.readFileSync(path.join(cwd, relativePath), "utf8"),
  }));
}

/**
 * Ensures the template documents every real process.env consumer, including dynamic origin names,
 * and rejects undocumented template settings. Errors contain variable names only.
 */
export function validateTemplateCoverage({
  templateText,
  sourceTexts,
  contract = ENVIRONMENT_CONTRACT,
}) {
  const templateKeys = parseEnvTemplateKeys(templateText);
  const referenced = new Set();
  for (const sourceText of sourceTexts) {
    for (const name of extractEnvironmentNames(sourceText))
      referenced.add(name);
  }

  const errors = [];
  const contractNames = new Set(contract.sourceNames);
  const platformManaged = new Set(contract.platformManaged);
  const expectedTemplateKeys = new Set(contract.templateKeys);

  for (const name of [...referenced].sort()) {
    if (!platformManaged.has(name) && !contractNames.has(name)) {
      errors.push(
        issue(
          name,
          "is referenced in source but missing from ENVIRONMENT_CONTRACT",
        ),
      );
    }
  }
  for (const name of [...contractNames].sort()) {
    if (!referenced.has(name)) {
      errors.push(
        issue(
          name,
          "is in ENVIRONMENT_CONTRACT but no longer referenced in source",
        ),
      );
    }
  }
  for (const name of [...expectedTemplateKeys].sort()) {
    if (!templateKeys.has(name)) {
      errors.push(
        issue(
          name,
          "is documented by the contract but missing from .env.example",
        ),
      );
    }
  }
  for (const name of [...templateKeys].sort()) {
    if (!expectedTemplateKeys.has(name)) {
      errors.push(
        issue(
          name,
          "exists in .env.example but is not in ENVIRONMENT_CONTRACT",
        ),
      );
    }
  }

  return { ok: errors.length === 0, errors, referenced, templateKeys };
}

function printIssues(issues) {
  for (const { name, reason } of issues) {
    // Do not print values: environment values may contain credentials.
    console.error(`${name}: ${reason}`);
  }
}

function usage() {
  console.log("Usage: node scripts/check-env.mjs --mode runtime|ci|template");
}

function runCli() {
  let args = process.argv.slice(2);
  // `pnpm run` may preserve a leading delimiter; accept it without requiring callers to use one.
  if (args[0] === "--") args = args.slice(1);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return 0;
  }

  const modeIndex = args.indexOf("--mode");
  const mode = args[0] === "--template" ? "template" : args[modeIndex + 1];
  const hasTemplateShorthand = args.length === 1 && args[0] === "--template";
  const hasExplicitMode = args.length === 2 && modeIndex === 0 && Boolean(mode);
  if (!hasTemplateShorthand && !hasExplicitMode) {
    usage();
    return 2;
  }

  if (mode === "template") {
    const templateText = fs.readFileSync(
      path.join(projectDirectory, ".env.example"),
      "utf8",
    );
    const result = validateTemplateCoverage({
      templateText,
      sourceTexts: readEnvironmentReferenceSources(projectDirectory).map(
        ({ text }) => text,
      ),
    });
    if (!result.ok) {
      printIssues(result.errors);
      return 1;
    }
    console.log("environment template coverage passed");
    return 0;
  }

  try {
    if (mode === "runtime") loadLocalEnvironment();
    const result = validateEnvironment(process.env, mode);
    if (!result.ok) {
      printIssues(result.errors);
      return 1;
    }
    printIssues(result.warnings);
    console.log(`environment validation passed (${mode})`);
    return 0;
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "environment validation failed",
    );
    return 2;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = runCli();
}
