/**
 * Placeholder native application id. The buyer must replace this with the
 * identifier registered for their own Apple and Google developer accounts
 * before shipping a store build. It is shared by the API and the native client
 * so redirect validation never depends on caller input.
 */
export const CIRCLES_NATIVE_BUNDLE_ID = "com.circlesapp.circles" as const;
export const CIRCLES_NATIVE_OAUTH_SCHEME = "circles" as const;
export const CIRCLES_NATIVE_OAUTH_CALLBACK_PATH = "/oauth/callback" as const;

/**
 * Expo Linking.createURL("/oauth/callback", { scheme }) serializes this
 * custom-scheme callback with an empty authority (three slashes).
 */
export const CIRCLES_NATIVE_OAUTH_REDIRECT_URI =
  "circles:///oauth/callback" as const;

/**
 * OAuth native redirects must be byte-for-byte equal to the app-owned
 * AuthSession callback. URL normalization would incorrectly accept aliases.
 */
export function isCirclesNativeOAuthRedirectUri(value: string): boolean {
  return value === CIRCLES_NATIVE_OAUTH_REDIRECT_URI;
}
