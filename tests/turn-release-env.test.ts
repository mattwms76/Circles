import { describe, expect, it } from "vitest";
import {
  ENVIRONMENT_CONTRACT,
  validateEnvironment,
} from "../scripts/check-env.mjs";

import { loadTurnConfiguration } from "../server/turn-config";

describe("production relay environment contract", () => {
  it("documents relay server names without making CI need credentials", () => {
    expect(ENVIRONMENT_CONTRACT.sourceNames).toContain("TURN_SERVER_URLS");
    expect(ENVIRONMENT_CONTRACT.templateKeys).toContain("TURN_SHARED_SECRET");
    expect(validateEnvironment({}, "ci").ok).toBe(true);
  });
  it("requires relay setup only for the production runtime gate", () => {
    const result = validateEnvironment({ NODE_ENV: "production" }, "runtime");
    expect(result.errors).toContainEqual(
      expect.objectContaining({ name: "TURN_SERVER_URLS" }),
    );
    expect(result.errors).toContainEqual(
      expect.objectContaining({ name: "TURN_SHARED_SECRET" }),
    );
    expect(
      validateEnvironment({ NODE_ENV: "development" }, "runtime").errors.some(
        (item) => item.name.startsWith("TURN_"),
      ),
    ).toBe(false);
  });
  it("never returns actual relay secret values in diagnostics", () => {
    const marker = "synthetic-short-test-value";
    const result = validateEnvironment(
      { NODE_ENV: "production", TURN_SHARED_SECRET: marker },
      "runtime",
    );
    expect(result.errors).toContainEqual(
      expect.objectContaining({ name: "TURN_SHARED_SECRET" }),
    );
    expect(JSON.stringify(result)).not.toContain(marker);
  });
});

describe("blank optional relay placeholders", () => {
  it("allows direct/STUN development only when both settings are blank", () => {
    expect(
      loadTurnConfiguration({
        NODE_ENV: "development",
        TURN_SERVER_URLS: "",
        TURN_SHARED_SECRET: "",
      }),
    ).toBeNull();
  });
  it("still rejects blank production and partial relay setup", () => {
    expect(() =>
      loadTurnConfiguration({
        NODE_ENV: "production",
        TURN_SERVER_URLS: "",
        TURN_SHARED_SECRET: "",
      }),
    ).toThrow();
    expect(() =>
      loadTurnConfiguration({
        NODE_ENV: "development",
        TURN_SERVER_URLS: "turn:relay.example.invalid:3478",
        TURN_SHARED_SECRET: "",
      }),
    ).toThrow();
  });
});

describe("LiveKit SFU and managed TURN environment", () => {
  const liveKit = {
    NODE_ENV: "production",
    LIVEKIT_URL: "wss://circles-test.livekit.cloud",
    LIVEKIT_API_KEY: "APIsyntheticKey",
    LIVEKIT_API_SECRET: "synthetic-livekit-test-secret-0123456789abcdef",
  };
  const names = (items: { name: string }[]) => items.map((item) => item.name);

  it("documents the SFU and managed TURN names", () => {
    for (const name of [
      "LIVEKIT_URL",
      "LIVEKIT_API_KEY",
      "LIVEKIT_API_SECRET",
      "LIVE_SFU_VIEWER_LIMIT",
      "CLOUDFLARE_TURN_KEY_ID",
      "CLOUDFLARE_TURN_KEY_API_TOKEN",
    ]) {
      expect(ENVIRONMENT_CONTRACT.sourceNames).toContain(name);
      expect(ENVIRONMENT_CONTRACT.templateKeys).toContain(name);
    }
  });

  it("does not demand P2P TURN when production media uses the SFU", () => {
    const result = validateEnvironment(liveKit, "runtime");
    expect(names(result.errors)).not.toContain("TURN_SERVER_URLS");
    expect(names(result.errors)).not.toContain("TURN_SHARED_SECRET");
    expect(names(result.errors).some((name) => name.startsWith("LIVE"))).toBe(
      false,
    );
    expect(names(result.warnings)).not.toContain("LIVEKIT_URL");
  });

  it("warns that production without LiveKit falls back to a TURN-only P2P path", () => {
    const result = validateEnvironment({ NODE_ENV: "production" }, "runtime");
    expect(names(result.warnings)).toContain("LIVEKIT_URL");
    expect(names(result.errors)).toContain("TURN_SERVER_URLS");
  });

  it("accepts managed Cloudflare TURN in place of coturn for P2P", () => {
    const result = validateEnvironment(
      {
        NODE_ENV: "production",
        CLOUDFLARE_TURN_KEY_ID: "0123456789abcdef0123456789abcdef",
        CLOUDFLARE_TURN_KEY_API_TOKEN:
          "synthetic-cloudflare-turn-api-token-0123456789",
      },
      "runtime",
    );
    expect(names(result.errors)).not.toContain("TURN_SERVER_URLS");
    expect(names(result.errors)).not.toContain("CLOUDFLARE_TURN_KEY_ID");
  });

  it("rejects partial, insecure or mixed media settings without echoing values", () => {
    const marker = "synthetic-short-livekit";
    const cases: [Record<string, string>, string][] = [
      [{ ...liveKit, LIVEKIT_API_SECRET: "" }, "LIVEKIT_API_SECRET"],
      [{ ...liveKit, LIVEKIT_API_SECRET: marker }, "LIVEKIT_API_SECRET"],
      [{ ...liveKit, LIVEKIT_URL: "ws://circles.example.test" }, "LIVEKIT_URL"],
      [{ ...liveKit, LIVEKIT_URL: "wss://localhost:7880" }, "LIVEKIT_URL"],
      [{ ...liveKit, LIVEKIT_URL: "wss://x.example.test/rtc" }, "LIVEKIT_URL"],
      [{ ...liveKit, LIVE_SFU_VIEWER_LIMIT: "5001" }, "LIVE_SFU_VIEWER_LIMIT"],
      [
        {
          NODE_ENV: "production",
          CLOUDFLARE_TURN_KEY_ID: "0123456789abcdef0123456789abcdef",
        },
        "CLOUDFLARE_TURN_KEY_API_TOKEN",
      ],
      [
        {
          ...liveKit,
          CLOUDFLARE_TURN_KEY_ID: "0123456789abcdef0123456789abcdef",
          CLOUDFLARE_TURN_KEY_API_TOKEN:
            "synthetic-cloudflare-turn-api-token-0123456789",
          TURN_SERVER_URLS: "turns:relay.example.test:5349?transport=tcp",
          TURN_SHARED_SECRET: "synthetic-test-only-turn-shared-secret-value",
        },
        "CLOUDFLARE_TURN_KEY_ID",
      ],
    ];
    for (const [env, name] of cases) {
      const result = validateEnvironment(env, "runtime");
      expect(names(result.errors)).toContain(name);
      expect(JSON.stringify(result)).not.toContain(marker);
    }
    expect(
      names(
        validateEnvironment(
          {
            NODE_ENV: "development",
            LIVEKIT_URL: "ws://127.0.0.1:7880",
            LIVEKIT_API_KEY: "devkey",
            LIVEKIT_API_SECRET: "secret",
          },
          "runtime",
        ).errors,
      ).some((name) => name.startsWith("LIVEKIT")),
    ).toBe(false);
  });
});
