/** Reads APPLE_TEAM_ID, APPLE_BUNDLE_ID, ANDROID_PACKAGE_NAME and ANDROID_CERT_SHA256. */
export type AppLinkEnvironment = Readonly<Record<string, string | undefined>>;

export const APP_LINK_PATH_PREFIXES: readonly string[];
export const DEFAULT_APP_ID: string;

export function appleAppId(env?: AppLinkEnvironment): string | null;
export function androidCertFingerprints(
  env?: AppLinkEnvironment,
): string[] | null;

export type AppleAppSiteAssociation = {
  applinks: {
    apps: never[];
    details: {
      appIDs: string[];
      components: { "/": string }[];
      appID: string;
      paths: string[];
    }[];
  };
};
export function appleAppSiteAssociation(
  env?: AppLinkEnvironment,
): AppleAppSiteAssociation | null;

export type AndroidAssetLinks = {
  relation: string[];
  target: {
    namespace: "android_app";
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}[];
export function androidAssetLinks(
  env?: AppLinkEnvironment,
): AndroidAssetLinks | null;

export function wellKnownAppLinkFiles(env?: AppLinkEnvironment): {
  "/.well-known/apple-app-site-association": AppleAppSiteAssociation | null;
  "/.well-known/assetlinks.json": AndroidAssetLinks | null;
};
