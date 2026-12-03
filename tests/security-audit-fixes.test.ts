import { afterEach, describe, expect, it, vi } from "vitest";
import { ageStateFromRow } from "../server/age-space";
import { selfDeclaredAgeVerifier } from "../server/age-verification";
import { decryptSocialMedia, encryptSocialMedia } from "../server/social-core";
import { maintenanceJobsEnabled } from "../server/maintenance-scheduler";
import { loadTurnConfiguration } from "../server/turn-config";
import { securityControlsArmed } from "../server/_core/strict-runtime";

const originalMediaKey = process.env.CIRCLES_MEDIA_ENCRYPTION_KEY;
const originalRequireVerified = process.env.CIRCLES_REQUIRE_VERIFIED_AGE;

afterEach(() => {
  if (originalMediaKey === undefined) {
    delete process.env.CIRCLES_MEDIA_ENCRYPTION_KEY;
  } else {
    process.env.CIRCLES_MEDIA_ENCRYPTION_KEY = originalMediaKey;
  }
  if (originalRequireVerified === undefined) {
    delete process.env.CIRCLES_REQUIRE_VERIFIED_AGE;
  } else {
    process.env.CIRCLES_REQUIRE_VERIFIED_AGE = originalRequireVerified;
  }
  vi.unstubAllEnvs();
});

describe("security audit fixes", () => {
  it("grants a space to self-declared ages by default, and only to verified ages when required", () => {
    const selfDeclared = {
      status: "accepted",
      verificationStatus: "self_declared",
      band: "adult",
    } as const;
    expect(ageStateFromRow(selfDeclared, {})).toEqual({
      status: "accepted",
      band: "adult",
    });
    expect(
      ageStateFromRow(selfDeclared, { CIRCLES_REQUIRE_VERIFIED_AGE: "true" }),
    ).toEqual({ status: "pending_verification", band: null });
    expect(
      ageStateFromRow(
        { status: "accepted", verificationStatus: "verified", band: "adult" },
        { CIRCLES_REQUIRE_VERIFIED_AGE: "true" },
      ),
    ).toEqual({ status: "accepted", band: "adult" });
    expect(
      ageStateFromRow(selfDeclared, { CIRCLES_REQUIRE_VERIFIED_AGE: "yes" }),
    ).toEqual({ status: "accepted", band: "adult" });
  });

  it("lets the default verifier grant self-declared ages unless verified-only is on", async () => {
    const request = {
      userId: 1,
      dateOfBirth: "2000-01-01",
      band: "adult",
    } as const;
    delete process.env.CIRCLES_REQUIRE_VERIFIED_AGE;
    await expect(selfDeclaredAgeVerifier.verify(request)).resolves.toEqual({
      status: "self_declared",
    });
    process.env.CIRCLES_REQUIRE_VERIFIED_AGE = "true";
    await expect(selfDeclaredAgeVerifier.verify(request)).resolves.toEqual({
      status: "pending",
    });
  });

  it("arms production checks for a live Supabase URL even when NODE_ENV is development", () => {
    expect(
      securityControlsArmed({
        NODE_ENV: "development",
        SUPABASE_DATABASE_URL:
          "postgresql://postgres:synthetic@db.exampleprojectref000.supabase.co:5432/postgres",
      }),
    ).toBe(true);
    expect(
      securityControlsArmed({
        NODE_ENV: "development",
        SUPABASE_DATABASE_URL: "postgresql://postgres@127.0.0.1:5432/postgres",
      }),
    ).toBe(false);
    expect(
      maintenanceJobsEnabled({
        NODE_ENV: "development",
        SUPABASE_DATABASE_URL:
          "postgresql://postgres:synthetic@aws-1-example.pooler.supabase.com:5432/postgres",
      }),
    ).toBe(true);
    expect(() =>
      loadTurnConfiguration({
        NODE_ENV: "development",
        SUPABASE_DATABASE_URL:
          "postgresql://postgres:synthetic@db.exampleprojectref000.supabase.co:5432/postgres",
      }),
    ).toThrow(/TURN_SERVER_URLS/);
  });

  it("refuses to boot an armed process that omits the media key", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    // Post host-removal the boot assertion requires the canonical CIRCLES_* names and a
    // usable email-auth configuration, so satisfy those first and then assert on the two
    // security switches this test is about.
    vi.stubEnv("CIRCLES_APP_ID", "synthetic");
    vi.stubEnv("CIRCLES_SESSION_SECRET", "x".repeat(48));
    vi.stubEnv("CIRCLES_EMAIL_AUTH_ENABLED", "true");
    vi.stubEnv("SUPABASE_AUTH_URL", "https://abcdefghijklmnopqrst.supabase.co");
    vi.stubEnv(
      "SUPABASE_AUTH_PUBLISHABLE_KEY",
      "sb_publishable_synthetic_test_key",
    );
    vi.stubEnv("SUPABASE_DATABASE_URL", "postgresql://local/unused");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("CIRCLES_MEDIA_ENCRYPTION_KEY", "m".repeat(32));
    const flagged = await import("../server/_core/index");
    expect(() => flagged.assertTrustedProductionRuntime()).not.toThrow();
    vi.stubEnv("CIRCLES_MEDIA_ENCRYPTION_KEY", "");
    expect(() => flagged.assertTrustedProductionRuntime()).toThrow(
      /CIRCLES_MEDIA_ENCRYPTION_KEY/,
    );
  });

  it("seals new media with the dedicated key and still opens legacy frames", () => {
    delete process.env.CIRCLES_MEDIA_ENCRYPTION_KEY;
    const legacy = encryptSocialMedia(
      Buffer.from("legacy-photo"),
      "jwt-secret-value",
    );
    process.env.CIRCLES_MEDIA_ENCRYPTION_KEY =
      "dedicated-media-key-at-least-32-chars";
    const current = encryptSocialMedia(
      Buffer.from("current-photo"),
      "jwt-secret-value",
    );
    expect(decryptSocialMedia(legacy, "jwt-secret-value").toString()).toBe(
      "legacy-photo",
    );
    expect(decryptSocialMedia(current, "jwt-secret-value").toString()).toBe(
      "current-photo",
    );
    delete process.env.CIRCLES_MEDIA_ENCRYPTION_KEY;
    expect(() => decryptSocialMedia(current, "jwt-secret-value")).toThrow();
    expect(decryptSocialMedia(legacy, "jwt-secret-value").toString()).toBe(
      "legacy-photo",
    );
  });
});
