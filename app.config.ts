// Circles. Author: Grok.
// Load environment variables with proper priority (system > .env)
import "./scripts/load-env.js";
import type { ExpoConfig } from "expo/config";

// Placeholder store id. Replace com.circlesapp.circles with the buyer's own
// Apple bundle id and Android application id before a store submission.
// Bundle ID can only contain letters, numbers, and dots.
// Android requires each dot-separated segment to start with a letter.
const rawBundleId = "com.circlesapp.circles";
const bundleId =
  rawBundleId
    .replace(/[-_]/g, ".") // Replace hyphens/underscores with dots
    .replace(/[^a-zA-Z0-9.]/g, "") // Remove invalid chars
    .replace(/\.+/g, ".") // Collapse consecutive dots
    .replace(/^\.+|\.+$/g, "") // Trim leading/trailing dots
    .toLowerCase()
    .split(".")
    .map((segment) => {
      // Android requires each segment to start with a letter
      // Prefix with 'x' if segment starts with a digit
      return /^[a-zA-Z]/.test(segment) ? segment : "x" + segment;
    })
    .join(".") || "com.circlesapp.circles";
const schemeFromBundleId = "circles";

// Published web hosting answers every page path with one root document, so the publish
// build sets CIRCLES_WEB_OUTPUT=single. Preview and local development keep static output.
const webOutputSetting = process.env.CIRCLES_WEB_OUTPUT;
if (
  webOutputSetting !== undefined &&
  webOutputSetting !== "" &&
  webOutputSetting !== "single" &&
  webOutputSetting !== "static"
) {
  throw new Error('CIRCLES_WEB_OUTPUT must be "single" or "static" when set.');
}
const webOutput: "single" | "static" =
  webOutputSetting === "single" ? "single" : "static";

// Universal Links (iOS) / App Links (Android) host. Unset keeps the current
// vibie.social; an empty value builds without https link handling. The host must
// serve /.well-known/apple-app-site-association and /.well-known/assetlinks.json
// (docs/published-hosting.md), or verification fails and links open in the browser.
const DEFAULT_APP_LINK_HOST = "vibie.social";
const appLinkHostSetting = process.env.EXPO_PUBLIC_APP_LINK_HOST;
const appLinkHost =
  appLinkHostSetting === undefined
    ? DEFAULT_APP_LINK_HOST
    : appLinkHostSetting.trim().toLowerCase();
if (
  appLinkHost !== "" &&
  !/^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(?:\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/.test(
    appLinkHost,
  )
) {
  throw new Error(
    "EXPO_PUBLIC_APP_LINK_HOST must be a bare host name such as vibie.social (no scheme, path, port or wildcard), or empty to disable app links.",
  );
}
// Keep in sync with APP_LINK_PATH_PREFIXES in server/_core/app-links.mjs.
const APP_LINK_PATH_PREFIXES = [
  "/circle/",
  "/live/",
  "/chat/",
  "/invite/",
] as const;

const env = {
  // App branding - update these values directly (do not use env vars)
  appName: "Circles",
  appSlug: "circles",
  // Bundled mark. assets/images/icon.png is the store icon; circles-logo.png is the
  // previous hosted mark, now stored in the repository.
  scheme: schemeFromBundleId,
  iosBundleId: bundleId,
  androidPackage: bundleId,
};

// Expo serializes this browser-safe subset into native and web bundles. The server-only
// CIRCLES_SESSION_SECRET and CIRCLES_STORAGE_SECRET must never enter this object.
const publicRuntime = {
  oauthPortalUrl: process.env.EXPO_PUBLIC_OAUTH_PORTAL_URL ?? "",
  oauthServerUrl: process.env.EXPO_PUBLIC_OAUTH_SERVER_URL ?? "",
  appId:
    process.env.CIRCLES_APP_ID ??
    process.env.EXPO_PUBLIC_APP_ID ??
    process.env.VITE_APP_ID ??
    "",
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
  supabaseAuthUrl: process.env.EXPO_PUBLIC_SUPABASE_AUTH_URL ?? "",
};

const config: ExpoConfig = {
  name: env.appName,
  slug: env.appSlug,
  version: "1.0.0",
  extra: publicRuntime,
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: env.scheme,
  userInterfaceStyle: "light",
  ios: {
    supportsTablet: true,
    bundleIdentifier: env.iosBundleId,
    ...(appLinkHost ? { associatedDomains: [`applinks:${appLinkHost}`] } : {}),
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    adaptiveIcon: {
      backgroundColor: "#ED604A",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    package: env.androidPackage,
    permissions: ["POST_NOTIFICATIONS"],
    intentFilters: [
      // Custom scheme links. Never autoVerify: there is no host to verify.
      {
        action: "VIEW",
        data: [{ scheme: env.scheme }],
        category: ["BROWSABLE", "DEFAULT"],
      },
      // Verified https App Links for the link host only. Android combines every
      // data element in one filter, so this filter holds only https + that host.
      ...(appLinkHost
        ? [
            {
              action: "VIEW",
              autoVerify: true,
              data: APP_LINK_PATH_PREFIXES.map((pathPrefix) => ({
                scheme: "https",
                host: appLinkHost,
                pathPrefix,
              })),
              category: ["BROWSABLE", "DEFAULT"],
            },
          ]
        : []),
    ],
  },
  web: {
    bundler: "metro",
    output: webOutput,
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "expo-asset",
    "expo-font",
    "expo-image",
    "expo-router",
    "expo-secure-store",
    "expo-status-bar",
    [
      "expo-camera",
      {
        cameraPermission:
          "Allow Circles to use your camera to record clips and join live conversations.",
        microphonePermission:
          "Allow Circles to record audio for clips and live conversations.",
        recordAudioAndroid: true,
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission:
          "Allow Circles to access photos and videos you choose to share.",
      },
    ],
    // LiveKit SFU media: LiveKit's Expo plugin plus the WebRTC permissions
    // plugin, as documented for @livekit/react-native on Expo.
    "@livekit/react-native-expo-plugin",
    [
      "@config-plugins/react-native-webrtc",
      {
        cameraPermission:
          "Allow Circles to use your camera to record clips and join live conversations.",
        microphonePermission:
          "Allow Circles to record audio for clips and live conversations.",
      },
    ],
    [
      "expo-audio",
      {
        microphonePermission:
          "Allow Circles to record audio for clips and live conversations.",
      },
    ],
    [
      "expo-video",
      {
        supportsBackgroundPlayback: true,
        supportsPictureInPicture: true,
      },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/images/splash-icon.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: "#F9F8F5",
        dark: {
          backgroundColor: "#F9F8F5",
        },
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          buildArchs: ["armeabi-v7a", "arm64-v8a"],
          minSdkVersion: 24,
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
