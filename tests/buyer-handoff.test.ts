import { describe, expect, it, vi } from "vitest";

import { configuredEmailAuth } from "../server/_core/email-auth-provider";
import { absoluteSupabaseSignedUrl } from "../server/storage";
import {
  MANAGED_MEDIA_URL_PREFIX,
  isTrustedStarterMediaUrl,
  managedSocialMediaKeyFromUrl,
  managedSocialMediaUrlForKey,
  TRUSTED_STARTER_MEDIA_URLS,
} from "../shared/media";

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

  it("maps managed media keys to the single /media/ prefix", () => {
    expect(MANAGED_MEDIA_URL_PREFIX).toBe("/media/");
    expect(
      managedSocialMediaKeyFromUrl(
        `${MANAGED_MEDIA_URL_PREFIX}${ENCRYPTED_KEY}`,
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

  it("trusts only in-repo starter paths, with no remote host URLs", () => {
    expect(isTrustedStarterMediaUrl("/starter/mountains.jpg")).toBe(true);
    expect(isTrustedStarterMediaUrl("https://example.test/a.jpg")).toBe(false);
    expect(
      [...TRUSTED_STARTER_MEDIA_URLS].every((u) => u.startsWith("/starter/")),
    ).toBe(true);
  });
});
