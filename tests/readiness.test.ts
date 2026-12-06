import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkBackendReadiness,
  publicReadinessFromStatus,
} from "../server/_core/readiness";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  loadTurnConfiguration: vi.fn(),
  isLiveFeatureEnabled: vi.fn(),
}));

vi.mock("../server/db", () => ({
  getDb: async () => ({ $client: { query: mocks.query } }),
}));
vi.mock("../server/turn-config", () => ({
  loadTurnConfiguration: mocks.loadTurnConfiguration,
}));
vi.mock("../server/rate-limit", () => ({
  describeRateLimitStore: () => ({
    configured: "database",
    fellBackToMemory: false,
  }),
}));
vi.mock("../server/platform-settings", () => ({
  isLiveFeatureEnabled: mocks.isLiveFeatureEnabled,
}));

describe("CBA-11 sanitized relay deployment readiness", () => {
  beforeEach(() => {
    mocks.query.mockReset().mockResolvedValue({
      rows: [
        {
          runtime_role: "circles_app_runtime",
          required: false, // Explicit legacy27 marker absence, not actual49 proof.
          approved_products_required: false,
          app_table_count: 27,
          oauth_store_ready: true,
          rate_limit_store_ready: true,
          critical_contract_ready: true,
        },
      ],
    });
    mocks.loadTurnConfiguration.mockReset().mockReturnValue(null);
    mocks.isLiveFeatureEnabled.mockReset().mockResolvedValue(false);
  });

  it("keeps core readiness healthy while explicitly failing live-ready when TURN is unavailable", async () => {
    const status = await checkBackendReadiness({ emailAuthEnabled: false });

    expect(status).toEqual({
      ok: true,
      database: true,
      oauthState: true,
      rateLimitStore: true,
      liveRelay: false,
      mediaUploadBudget: false,
    });
    expect(publicReadinessFromStatus(status)).toEqual({
      ok: true,
      liveRelay: false,
      liveReady: false,
      rateLimitStore: true,
      mediaUploadBudget: false,
      mediaUploadReady: false,
    });
  });

  it("requires the production Live acceptance switch even when TURN is configured", async () => {
    const previous = {
      nodeEnv: process.env.NODE_ENV,
      accepted: process.env.CIRCLES_LIVE_RELEASE_ACCEPTED,
      settings: process.env.CIRCLES_PLATFORM_SETTINGS_ENABLED,
    };
    try {
      process.env.NODE_ENV = "production";
      delete process.env.CIRCLES_LIVE_RELEASE_ACCEPTED;
      delete process.env.CIRCLES_PLATFORM_SETTINGS_ENABLED;
      mocks.loadTurnConfiguration.mockReturnValue({
        urls: ["turn:relay.example:3478"],
      });

      const unavailable = await checkBackendReadiness({
        emailAuthEnabled: false,
      });
      expect(unavailable.ok).toBe(true);
      expect(unavailable.liveRelay).toBe(false);
      expect(publicReadinessFromStatus(unavailable).liveReady).toBe(false);

      process.env.CIRCLES_LIVE_RELEASE_ACCEPTED = "true";
      process.env.CIRCLES_PLATFORM_SETTINGS_ENABLED = "true";
      const adminDisabled = await checkBackendReadiness({
        emailAuthEnabled: false,
      });
      expect(adminDisabled.liveRelay).toBe(false);
      expect(publicReadinessFromStatus(adminDisabled).liveReady).toBe(false);

      mocks.isLiveFeatureEnabled.mockResolvedValue(true);
      const accepted = await checkBackendReadiness({ emailAuthEnabled: false });
      expect(accepted.liveRelay).toBe(true);
      expect(publicReadinessFromStatus(accepted).liveReady).toBe(true);
    } finally {
      if (previous.nodeEnv === undefined)
        Reflect.deleteProperty(process.env, "NODE_ENV");
      else process.env.NODE_ENV = previous.nodeEnv;
      if (previous.accepted === undefined)
        delete process.env.CIRCLES_LIVE_RELEASE_ACCEPTED;
      else process.env.CIRCLES_LIVE_RELEASE_ACCEPTED = previous.accepted;
      if (previous.settings === undefined)
        delete process.env.CIRCLES_PLATFORM_SETTINGS_ENABLED;
      else process.env.CIRCLES_PLATFORM_SETTINGS_ENABLED = previous.settings;
    }
  });

  it("marks readiness unhealthy when limits use process memory instead of the shared store", async () => {
    const status = await checkBackendReadiness({
      emailAuthEnabled: false,
      describeRateLimitStore: () => ({
        configured: "memory",
        fellBackToMemory: false,
      }),
    });

    expect(status).toMatchObject({
      ok: false,
      database: true,
      rateLimitStore: false,
    });
    expect(publicReadinessFromStatus(status).rateLimitStore).toBe(false);
  });

  it("requires both core and ledger readiness for uploads without coupling relay readiness", () => {
    expect(
      publicReadinessFromStatus({
        ok: true,
        liveRelay: false,
        mediaUploadBudget: true,
        rateLimitStore: true,
      }),
    ).toEqual({
      ok: true,
      liveRelay: false,
      liveReady: false,
      rateLimitStore: true,
      mediaUploadBudget: true,
      mediaUploadReady: true,
    });
    expect(
      publicReadinessFromStatus({
        ok: false,
        liveRelay: true,
        mediaUploadBudget: true,
        rateLimitStore: true,
      }),
    ).toEqual({
      ok: false,
      liveRelay: true,
      liveReady: false,
      rateLimitStore: true,
      mediaUploadBudget: true,
      mediaUploadReady: false,
    });
  });
});
