import { describe, expect, it } from "vitest";
import { assertReleaseFixtureEnvironment } from "../scripts/lib/release-isolation.mjs";
const synthetic = {
  NODE_ENV: "test",
  CIRCLES_DISABLE_DOTENV: "1",
  EXPO_NO_DOTENV: "1",
  JWT_SECRET:
    "synthetic-release-signing-material-never-a-provider-or-production-secret",
  CIRCLES_APP_ID: "circles-release-synthetic",
};
describe("release fixtures cannot inherit production/provider configuration", () => {
  it("accepts only the explicitly synthetic stripped runner", () => {
    expect(() => assertReleaseFixtureEnvironment(synthetic)).not.toThrow();
    for (const override of [
      { JWT_SECRET: "not-the-synthetic-secret" },
      { NODE_ENV: "production" },
      { CIRCLES_APP_ID: "other" },
      { EXPO_NO_DOTENV: "0" },
    ])
      expect(() =>
        assertReleaseFixtureEnvironment({ ...synthetic, ...override }),
      ).toThrow();
  });
  it.each([
    "DATABASE_URL",
    "SUPABASE_DATABASE_URL",
    "CIRCLES_STORAGE_SECRET",
    "CIRCLES_GOOGLE_CLIENT_ID",
    "CIRCLES_MEDIA_ENCRYPTION_KEY",
    "LIVEKIT_URL",
    "TURN_SERVER_URLS",
    "GITHUB_TOKEN",
    "DATABASE_DSN",
    "PROVIDER_PRIVATE_KEY",
  ])(
    "refuses inherited %s even when another source claims fixture ownership",
    (name) => {
      expect(() =>
        assertReleaseFixtureEnvironment({
          ...synthetic,
          [name]: "synthetic-forbidden-config",
        }),
      ).toThrow("inherited_configuration");
    },
  );
});
