import { describe, expect, it } from "vitest";
import {
  CIRCLES_NATIVE_BUNDLE_ID,
  CIRCLES_NATIVE_OAUTH_CALLBACK_PATH,
  CIRCLES_NATIVE_OAUTH_REDIRECT_URI,
  CIRCLES_NATIVE_OAUTH_SCHEME,
  isCirclesNativeOAuthRedirectUri,
} from "../shared/oauth-redirect-contract";

describe("Circles native OAuth redirect contract", () => {
  it("keeps the immutable bundle-derived scheme and AuthSession callback aligned", () => {
    expect(CIRCLES_NATIVE_BUNDLE_ID).toBe("com.circlesapp.circles");
    expect(CIRCLES_NATIVE_OAUTH_SCHEME).toBe("circles");
    expect(CIRCLES_NATIVE_OAUTH_CALLBACK_PATH).toBe("/oauth/callback");
    expect(CIRCLES_NATIVE_OAUTH_REDIRECT_URI).toBe("circles:///oauth/callback");
    expect(
      isCirclesNativeOAuthRedirectUri(CIRCLES_NATIVE_OAUTH_REDIRECT_URI),
    ).toBe(true);
  });

  it("rejects scheme, authority, path, encoding, and URL-component aliases", () => {
    for (const candidate of [
      "otherapp999999999999999:///oauth/callback",
      "circles://oauth/callback",
      "circles:///oauth/other",
      "circles:///oauth%2Fcallback",
      "circles:///oauth%2ecallback",
      "circles:///oauth/./callback",
      "circles:///oauth/callback?next=attacker",
      "circles:///oauth/callback#fragment",
      "circles://user@oauth/callback",
      "circles://oauth:443/callback",
      "otherapp:///oauth/callback",
    ]) {
      expect(isCirclesNativeOAuthRedirectUri(candidate)).toBe(false);
    }
  });
});
