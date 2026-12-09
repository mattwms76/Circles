/**
 * Universal Links (iOS) and App Links (Android) verification files, built from
 * the environment. Shared by the API routes (server/_core/well-known.ts) and the
 * published web build (scripts/write-well-known.mjs). A file is only produced
 * when every value it needs is present and valid; otherwise the caller answers
 * 404, because an invalid association file is worse than none.
 */

/** Shared by Universal Links and App Links; keep in sync with app.config.ts. */
export const APP_LINK_PATH_PREFIXES = Object.freeze([
  "/circle/",
  "/live/",
  "/chat/",
  "/invite/",
]);

/** The placeholder store id in app.config.ts (ios.bundleIdentifier / android.package). */
export const DEFAULT_APP_ID = "com.circlesapp.circles";

const APPLE_TEAM_ID_PATTERN = /^[A-Z0-9]{10}$/;
const IOS_BUNDLE_ID_PATTERN = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const ANDROID_PACKAGE_PATTERN =
  /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
const SHA256_FINGERPRINT_PATTERN = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

function trimmed(value) {
  return typeof value === "string" ? value.trim() : "";
}

/** `TEAMID.bundle.id`, or null when the team id or bundle id is missing or invalid. */
export function appleAppId(env = process.env) {
  const teamId = trimmed(env.APPLE_TEAM_ID);
  const bundleId = trimmed(env.APPLE_BUNDLE_ID) || DEFAULT_APP_ID;
  if (!APPLE_TEAM_ID_PATTERN.test(teamId)) return null;
  if (!IOS_BUNDLE_ID_PATTERN.test(bundleId)) return null;
  return `${teamId}.${bundleId}`;
}

/** Normalised SHA-256 signing-certificate fingerprints, or null when any is invalid. */
export function androidCertFingerprints(env = process.env) {
  const raw = trimmed(env.ANDROID_CERT_SHA256);
  if (!raw) return null;
  const fingerprints = raw
    .split(",")
    .map((entry) => entry.trim().toUpperCase())
    .filter(Boolean);
  if (fingerprints.length === 0) return null;
  if (!fingerprints.every((entry) => SHA256_FINGERPRINT_PATTERN.test(entry)))
    return null;
  return [...new Set(fingerprints)];
}

/** The apple-app-site-association document, or null when it cannot be valid. */
export function appleAppSiteAssociation(env = process.env) {
  const appId = appleAppId(env);
  if (!appId) return null;
  const paths = APP_LINK_PATH_PREFIXES.map((prefix) => `${prefix}*`);
  return {
    applinks: {
      // iOS 13+ reads appIDs/components; older releases read appID/paths.
      apps: [],
      details: [
        {
          appIDs: [appId],
          components: paths.map((path) => ({ "/": path })),
          appID: appId,
          paths,
        },
      ],
    },
  };
}

/** The Digital Asset Links statement list, or null when it cannot be valid. */
export function androidAssetLinks(env = process.env) {
  const fingerprints = androidCertFingerprints(env);
  const packageName = trimmed(env.ANDROID_PACKAGE_NAME) || DEFAULT_APP_ID;
  if (!fingerprints || !ANDROID_PACKAGE_PATTERN.test(packageName)) return null;
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

/** Served path → document (or null) for every verification file. */
export function wellKnownAppLinkFiles(env = process.env) {
  return {
    "/.well-known/apple-app-site-association": appleAppSiteAssociation(env),
    "/.well-known/assetlinks.json": androidAssetLinks(env),
  };
}
