import { describe, expect, it, vi } from "vitest";

import { configuredEmailAuth } from "../server/_core/email-auth-provider";
import { absoluteSupabaseSignedUrl } from "../server/storage";
import {
  LEGACY_MANAGED_MEDIA_URL_PREFIX,
  MANAGED_MEDIA_URL_PREFIX,
  managedSocialMediaKeyFromUrl,
  managedSocialMediaUrlForKey,
} from "../shared/media";
import {
  LEGACY_STARTER_MEDIA_PATHS,
  rewriteLegacyStarterMediaUrl,
} from "../shared/legacy-starter-media";

const ENCRYPTED_KEY =
  "social-encrypted/12/12345678-1234-4234-8234-123456789abc.jpg.enc";

describe("buyer handoff auth and storage", () => {
  it("accepts any Supabase project origin for email auth", () => {
    const config = configuredEmailAuth({
      CIRCLES_EMAIL_AUTH_ENABLED: "true",
      SUPABASE_AUTH_URL: "https://abcdefghijklmnopqrst.supabase.co",
      SUPABASE_AUTH_PUBLISHABLE_KEY: "sb_publishable_synthetic_test_key",
    } as unknown as NodeJS.ProcessEnv);
    expect(config?.authUrl).toBe("https://abcdefghijklmnopqrst.supabase.co");
  });

  it("rejects a non-Supabase auth host", () => {
    expect(
      configuredEmailAuth({
        CIRCLES_EMAIL_AUTH_ENABLED: "true",
        SUPABASE_AUTH_URL: "https://auth.example.test",
        SUPABASE_AUTH_PUBLISHABLE_KEY: "sb_publishable_synthetic_test_key",
      } as unknown as NodeJS.ProcessEnv),
    ).toBeNull();
  });

  it("reads the historical media prefix and writes the new one", () => {
    expect(MANAGED_MEDIA_URL_PREFIX).toBe("/media/");
    expect(
      managedSocialMediaKeyFromUrl(
        `${LEGACY_MANAGED_MEDIA_URL_PREFIX}${ENCRYPTED_KEY}`,
      ),
    ).toBe(ENCRYPTED_KEY);
    expect(managedSocialMediaUrlForKey(ENCRYPTED_KEY)).toBe(
      `${MANAGED_MEDIA_URL_PREFIX}${ENCRYPTED_KEY}`,
    );
  });

  it("turns a Supabase relative signed path into an absolute object URL", () => {
    expect(
      absoluteSupabaseSignedUrl(
        "https://abcdefghijklmnopqrst.supabase.co",
        "/object/sign/circles-media/a.jpg?token=abc",
      ),
    ).toBe(
      "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/sign/circles-media/a.jpg?token=abc",
    );
  });

  it("treats Supabase Storage settings as configured object storage", async () => {
    vi.resetModules();
    vi.stubEnv(
      "CIRCLES_STORAGE_URL",
      "https://abcdefghijklmnopqrst.supabase.co",
    );
    vi.stubEnv("CIRCLES_STORAGE_SECRET", "service-role-test-secret");
    vi.stubEnv("CIRCLES_STORAGE_BUCKET", "circles-media");
    vi.stubEnv(
      "CIRCLES_STORAGE_OBJECT_ORIGINS",
      "https://abcdefghijklmnopqrst.supabase.co",
    );
    const storage = await import("../server/storage");
    expect(storage.objectStorageIsConfigured()).toBe(true);
    vi.unstubAllEnvs();
  });

  it("rewrites a stored starter photograph to the in-repo path", () => {
    const [legacy, path] = Object.entries(LEGACY_STARTER_MEDIA_PATHS)[0];
    expect(path.startsWith("/starter/")).toBe(true);
    expect(rewriteLegacyStarterMediaUrl(legacy)).toBe(path);
    expect(rewriteLegacyStarterMediaUrl("/starter/mountains.jpg")).toBe(
      "/starter/mountains.jpg",
    );
  });
});
