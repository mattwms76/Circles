import { afterEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import {
  MOBILE_FEATURE_SETTING_KEYS,
  parseMobileFeatureSettings,
} from "../shared/platform-settings";
import {
  assertPlatformFeature,
  assertPlatformUploadSize,
  assertSocialWritesOpen,
  getPlatformStatus,
} from "../server/platform-settings";
import {
  platformCreationIssue,
  platformUploadLimitMb,
} from "../lib/platform-feature-ui";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../server/db", () => ({ getDb: mocks.getDb }));
const settings = {
  registrationsOpen: true,
  circleCreationEnabled: true,
  liveStreamingEnabled: true,
  maintenanceMode: false,
  maxUploadMb: 20,
};
function reader(value: unknown = settings) {
  return { execute: vi.fn(async () => ({ rows: [{ settings: value }] })) };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
function off(armed = false) {
  vi.stubEnv("NODE_ENV", armed ? "production" : "test");
  vi.stubEnv("SUPABASE_DATABASE_URL", "");
  vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "");
}

describe("G06 exact five-key admission and armed-off alignment (mock executor)", () => {
  it("keeps exactly five keys and rejects threshold, nonobject, partial and fractional inputs", () => {
    expect(Object.keys(parseMobileFeatureSettings(settings)!)).toEqual(
      MOBILE_FEATURE_SETTING_KEYS,
    );
    for (const invalid of [
      null,
      [],
      true,
      {},
      { ...settings, reportThreshold: 3 },
      { ...settings, maxUploadMb: 1.5 },
      { ...settings, maxUploadMb: 0 },
      { ...settings, maxUploadMb: 21 },
      { ...settings, registrationsOpen: "true" },
    ]) {
      expect(parseMobileFeatureSettings(invalid)).toBeNull();
    }
  });
  it("denies every creation mode when off in an armed runtime without a database read", async () => {
    off(true);
    const db = reader();
    const status = await getPlatformStatus();
    expect(status.writeAvailability).toBe("unavailable");
    for (const mode of ["post", "story", "circle", "live"] as const) {
      expect(platformCreationIssue(status, mode)).not.toBeNull();
    }
    await expect(assertSocialWritesOpen(db)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      assertPlatformFeature(db, "circleCreationEnabled"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertPlatformUploadSize(db, 1)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(db.execute).not.toHaveBeenCalled();
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("arms cloud-targeted development without returning any target configuration", async () => {
    off();
    // Synthetic URL only. No connection is opened in off mode.
    vi.stubEnv("SUPABASE_DATABASE_URL", "https://synthetic.supabase.co");
    const status = await getPlatformStatus();
    expect(status.writeAvailability).toBe("unavailable");
    expect(JSON.stringify(status)).not.toContain("supabase");
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("preserves explicit unarmed local off-mode admissions and 20 MiB hard cap", async () => {
    off();
    const db = reader();
    expect((await getPlatformStatus()).writeAvailability).toBe("available");
    await expect(assertSocialWritesOpen(db)).resolves.toBeUndefined();
    await expect(
      assertPlatformUploadSize(db, 20 * 1024 * 1024),
    ).resolves.toBeUndefined();
    await expect(
      assertPlatformUploadSize(db, 20 * 1024 * 1024 + 1),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.execute).not.toHaveBeenCalled();
  });
  it("uses only the new admission reader, not the immutable locking v1 reader", async () => {
    off();
    vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "true");
    const execute = vi.fn(async (_query: SQL) => ({ rows: [{ settings }] }));
    await assertSocialWritesOpen({ execute });
    const query = execute.mock.calls[0]?.[0];
    expect(new PgDialect().sqlToQuery(query!).sql).toContain(
      "read_mobile_feature_settings_v2()",
    );
  });
  it("maintenance denies text/story as well as circle/live/media without inventing live continuity", async () => {
    off();
    vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "true");
    const db = reader({ ...settings, maintenanceMode: true });
    mocks.getDb.mockResolvedValue(db);
    const status = await getPlatformStatus();
    expect(status.writeAvailability).toBe("unavailable");
    for (const mode of ["post", "story", "circle", "live"] as const) {
      expect(platformCreationIssue(status, mode)).toMatch(/maintenance/);
    }
    await expect(assertSocialWritesOpen(db)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      assertPlatformFeature(db, "liveStreamingEnabled"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("denies every mode while status is missing or the active reader is malformed", async () => {
    off();
    vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "true");
    mocks.getDb.mockResolvedValue(reader({ ...settings, maxUploadMb: 21 }));
    const status = await getPlatformStatus();
    for (const mode of ["post", "story", "circle", "live"] as const) {
      expect(platformCreationIssue(status, mode)).toMatch(/unavailable/);
      expect(platformCreationIssue(undefined, mode)).toMatch(/Checking/);
    }
    expect(platformUploadLimitMb(status)).toBe(20);
  });
  it("rechecks limits without caching and accepts exactly the integer 1 MiB boundary", async () => {
    off();
    vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "true");
    const db = reader({ ...settings, maxUploadMb: 1 });
    await expect(
      assertPlatformUploadSize(db, 1024 * 1024),
    ).resolves.toBeUndefined();
    await expect(
      assertPlatformUploadSize(db, 1024 * 1024 + 1),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    for (const bytes of [0, -1, 1.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(assertPlatformUploadSize(db, bytes)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    }
    expect(db.execute).toHaveBeenCalledTimes(2);
  });
});
