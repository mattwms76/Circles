import { beforeAll, describe, expect, it } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import {
  configuredGoogleProvider,
  googleAuthorizationUrl,
  googleFlowSecret,
  verifyGoogleIdToken,
} from "../server/_core/google-provider";
import {
  installConfiguredAgeVerifier,
  getAgeVerifier,
} from "../server/age-verification";
const environment = {
  NODE_ENV: "test" as const,
  CIRCLES_GOOGLE_AUTH_ENABLED: "true",
  CIRCLES_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
  CIRCLES_GOOGLE_CLIENT_SECRET: "synthetic-not-live",
  CIRCLES_GOOGLE_CALLBACK_URI:
    "https://auth.synthetic.invalid/api/auth/google/callback",
  CIRCLES_GOOGLE_FRONTEND_ORIGIN: "https://auth.synthetic.invalid",
};
const config = configuredGoogleProvider(environment)!;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let jwks: ReturnType<typeof createLocalJWKSet>;
beforeAll(async () => {
  keys = await generateKeyPair("RS256", { extractable: true });
  jwks = createLocalJWKSet({
    keys: [
      { ...(await exportJWK(keys.publicKey)), kid: "synthetic", alg: "RS256" },
    ],
  });
});
async function token(
  claims: Record<string, unknown> = {},
  issuer = "https://accounts.google.com",
  audience = config.clientId,
  expires = "5m",
) {
  return new SignJWT({
    sub: "immutable-google-sub",
    nonce: "expected-nonce",
    email: "first@example.invalid",
    email_verified: true,
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: "synthetic" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(keys.privateKey);
}
describe("Google OIDC signed local-key protocol regressions (not provider activation)", () => {
  it("requires complete explicit opt-in and exact HTTPS callback configuration", () => {
    expect(config).not.toBeNull();
    expect(configuredGoogleProvider({ NODE_ENV: "test" })).toBeNull();
    for (const value of [
      "https://auth.synthetic.invalid/api/auth/google/callback?redirect=evil",
      "https://user:pass@auth.synthetic.invalid/api/auth/google/callback",
      "http://auth.synthetic.invalid/api/auth/google/callback",
      "https://auth.synthetic.invalid/other",
    ])
      expect(
        configuredGoogleProvider({
          ...environment,
          CIRCLES_GOOGLE_CALLBACK_URI: value,
        }),
      ).toBeNull();
    expect(
      configuredGoogleProvider({
        ...environment,
        CIRCLES_GOOGLE_CLIENT_SECRET: "",
      }),
    ).toBeNull();
  });
  it("uses S256, distinct nonce, exact callback and no offline provider access", () => {
    const state = "s".repeat(43);
    const url = new URL(googleAuthorizationUrl(config, state));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("state")).toBe(state);
    expect(url.searchParams.get("nonce")).toBe(
      googleFlowSecret(state, "nonce"),
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).not.toBe(
      googleFlowSecret(state, "pkce"),
    );
    expect(url.searchParams.get("access_type")).toBe("online");
    expect(url.searchParams.get("redirect_uri")).toBe(config.callbackUri);
  });
  it("verifies signed issuer/audience/expiry/nonce and maps immutable sub separately from email", async () => {
    const first = await verifyGoogleIdToken(
      await token(),
      config,
      "expected-nonce",
      jwks,
    );
    const changed = await verifyGoogleIdToken(
      await token({ email: "changed@example.invalid" }),
      config,
      "expected-nonce",
      jwks,
    );
    expect(first.subject).toBe(changed.subject);
    expect(first.issuer).toBe("https://accounts.google.com");
  });
  it("rejects signed but wrong issuer, audience, nonce, azp, unverified email and expired tokens", async () => {
    for (const value of [
      await token({}, "https://evil.invalid"),
      await token({}, undefined, "other-client"),
      await token({ nonce: "other" }),
      await token({ azp: "other-client" }),
      await token({ email_verified: false }),
      await token({}, undefined, undefined, "-1s"),
    ])
      await expect(
        verifyGoogleIdToken(value, config, "expected-nonce", jwks),
      ).rejects.toThrow();
  });
  it("keeps self-declaration as default, selected unavailable HTTP verifier pending, and rejects unknown selectors", async () => {
    installConfiguredAgeVerifier({ NODE_ENV: "test" });
    expect(getAgeVerifier().method).toBe("self_declared");
    installConfiguredAgeVerifier({
      NODE_ENV: "test",
      CIRCLES_AGE_VERIFIER: "http",
    });
    expect(
      await getAgeVerifier().verify({
        userId: 1,
        dateOfBirth: "2000-01-01",
        band: "adult",
      }),
    ).toEqual({ status: "pending" });
    expect(() =>
      installConfiguredAgeVerifier({
        NODE_ENV: "test",
        CIRCLES_AGE_VERIFIER: "unknown",
      }),
    ).toThrow();
    installConfiguredAgeVerifier({ NODE_ENV: "test" });
  });
});
