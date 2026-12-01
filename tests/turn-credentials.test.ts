import { describe, expect, it, vi } from "vitest";
import { createLiveIceConfiguration } from "../lib/live-ice";
import {
  loadTurnConfiguration,
  TURN_CREDENTIAL_TTL_SECONDS,
  TurnConfigurationError,
} from "../server/turn-config";
import {
  CLOUDFLARE_TURN_API_ORIGIN,
  issueTurnIceConfiguration,
  normalizeCloudflareIceServers,
  type TurnFetch,
} from "../server/turn-credentials";

const KEY_ID = "0123456789abcdef0123456789abcdef";
const API_TOKEN = "synthetic-cloudflare-turn-api-token-0123456789";
const CLOUDFLARE_ENV = {
  NODE_ENV: "production",
  CLOUDFLARE_TURN_KEY_ID: KEY_ID,
  CLOUDFLARE_TURN_KEY_API_TOKEN: API_TOKEN,
};
const CLOUDFLARE_RESPONSE = {
  iceServers: [
    {
      urls: ["stun:stun.cloudflare.com:3478", "stun:stun.cloudflare.com:53"],
    },
    {
      urls: [
        "turn:turn.cloudflare.com:3478?transport=udp",
        "turn:turn.cloudflare.com:53?transport=udp",
        "turn:turn.cloudflare.com:3478?transport=tcp",
        "turns:turn.cloudflare.com:5349?transport=tcp",
        "turns:turn.cloudflare.com:443?transport=tcp",
      ],
      username: "synthetic-short-lived-username",
      credential: "synthetic-short-lived-credential",
    },
  ],
};

function fakeFetch(status: number, body: unknown) {
  return vi.fn<TurnFetch>(async () => ({
    status,
    json: async () => body,
  }));
}

describe("managed Cloudflare Realtime TURN", () => {
  it("loads a key-API configuration that satisfies production without coturn", () => {
    expect(loadTurnConfiguration(CLOUDFLARE_ENV)).toEqual({
      provider: "cloudflare",
      keyId: KEY_ID,
      apiToken: API_TOKEN,
    });
  });

  it("rejects partial, malformed, or mixed relay providers", () => {
    for (const env of [
      { ...CLOUDFLARE_ENV, CLOUDFLARE_TURN_KEY_API_TOKEN: "" },
      { ...CLOUDFLARE_ENV, CLOUDFLARE_TURN_KEY_ID: "" },
      { ...CLOUDFLARE_ENV, CLOUDFLARE_TURN_KEY_ID: "not a key" },
      { ...CLOUDFLARE_ENV, CLOUDFLARE_TURN_KEY_API_TOKEN: "short" },
      {
        ...CLOUDFLARE_ENV,
        TURN_SERVER_URLS: "turns:relay.example.test:5349?transport=tcp",
        TURN_SHARED_SECRET: "synthetic-test-only-turn-shared-secret",
      },
    ]) {
      expect(() => loadTurnConfiguration(env)).toThrow(TurnConfigurationError);
    }
  });

  it("mints short-lived per-join credentials with the server-only token", async () => {
    const config = loadTurnConfiguration(CLOUDFLARE_ENV);
    const fetch = fakeFetch(201, CLOUDFLARE_RESPONSE);
    const now = Date.UTC(2026, 11, 1, 12, 0, 0);
    const ice = await issueTurnIceConfiguration(7, config, { fetch, now });

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(
      `${CLOUDFLARE_TURN_API_ORIGIN}/v1/turn/keys/${KEY_ID}/credentials/generate-ice-servers`,
    );
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe(`Bearer ${API_TOKEN}`);
    expect(JSON.parse(init.body)).toEqual({ ttl: TURN_CREDENTIAL_TTL_SECONDS });

    // STUN and port-53 URLs are removed; only authenticated relays remain.
    expect(ice).toEqual({
      iceServers: [
        {
          urls: [
            "turn:turn.cloudflare.com:3478?transport=udp",
            "turn:turn.cloudflare.com:3478?transport=tcp",
            "turns:turn.cloudflare.com:5349?transport=tcp",
            "turns:turn.cloudflare.com:443?transport=tcp",
          ],
          username: "synthetic-short-lived-username",
          credential: "synthetic-short-lived-credential",
          credentialType: "password",
        },
      ],
      expiresAt: new Date(
        now + TURN_CREDENTIAL_TTL_SECONDS * 1000,
      ).toISOString(),
    });
    // The client never receives the long-lived key or token.
    expect(JSON.stringify(ice)).not.toContain(API_TOKEN);
    expect(JSON.stringify(ice)).not.toContain(KEY_ID);
  });

  it("produces a relay the client-side ICE validator accepts", async () => {
    const ice = await issueTurnIceConfiguration(
      7,
      loadTurnConfiguration(CLOUDFLARE_ENV),
      { fetch: fakeFetch(200, CLOUDFLARE_RESPONSE) },
    );
    const configuration = createLiveIceConfiguration(ice);
    expect(configuration.iceServers.some((server) => server.username)).toBe(
      true,
    );
  });

  it("fails closed without echoing provider bodies or the token", async () => {
    const config = loadTurnConfiguration(CLOUDFLARE_ENV);
    const failures: [TurnFetch, RegExp][] = [
      [fakeFetch(401, { error: "secret-provider-detail" }), /HTTP 401/],
      [fakeFetch(201, { iceServers: [] }), /usable relay/],
      [
        fakeFetch(201, {
          iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }],
        }),
        /usable relay/,
      ],
      [
        vi.fn<TurnFetch>(async () => {
          throw new Error(`network down ${API_TOKEN}`);
        }),
        /could not be issued/,
      ],
    ];
    for (const [fetch, message] of failures) {
      const error = await issueTurnIceConfiguration(7, config, { fetch }).catch(
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(TurnConfigurationError);
      expect(String(error)).toMatch(message);
      expect(String(error)).not.toContain(API_TOKEN);
      expect(String(error)).not.toContain("secret-provider-detail");
    }
  });

  it("aborts a slow provider request instead of holding the join open", async () => {
    const config = loadTurnConfiguration(CLOUDFLARE_ENV);
    const fetch = vi.fn<TurnFetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );
    await expect(
      issueTurnIceConfiguration(7, config, { fetch, timeoutMs: 5 }),
    ).rejects.toBeInstanceOf(TurnConfigurationError);
  });

  it("drops credential-bearing or unsafe provider URLs", () => {
    expect(() =>
      normalizeCloudflareIceServers(
        {
          iceServers: [
            {
              urls: ["turn:user@turn.example.test:3478"],
              username: "u",
              credential: "c",
            },
          ],
        },
        Date.now(),
        600,
      ),
    ).toThrow(TurnConfigurationError);
  });
});

describe("coturn TURN REST credentials", () => {
  it("still signs locally, without a provider request", async () => {
    const fetch = fakeFetch(500, {});
    const ice = await issueTurnIceConfiguration(
      7,
      loadTurnConfiguration({
        NODE_ENV: "production",
        TURN_SERVER_URLS: "turns:relay.example.test:5349?transport=tcp",
        TURN_SHARED_SECRET: "synthetic-test-only-turn-shared-secret",
      }),
      { fetch },
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(ice?.iceServers[0]?.username).toMatch(/^\d+:user-7$/);
  });

  it("returns null only for the non-production STUN path", async () => {
    await expect(issueTurnIceConfiguration(7, null)).resolves.toBeNull();
  });
});
