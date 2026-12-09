import { TokenVerifier } from "livekit-server-sdk";
import { describe, expect, it } from "vitest";
import {
  createLiveSfuCredentials,
  DEFAULT_LIVE_SFU_VIEWER_LIMIT,
  LIVEKIT_GENERATION_ATTRIBUTE,
  LIVEKIT_ROLE_ATTRIBUTE,
  LIVEKIT_TOKEN_TTL_SECONDS,
  liveKitIdentity,
  liveKitRoomName,
  LiveKitConfigurationError,
  loadLiveKitConfiguration,
  parseLiveKitIdentity,
  parseLiveKitRoomName,
  parseLiveSfuViewerLimit,
} from "../server/livekit-config";
import {
  describeLiveMediaTransport,
  isLiveAudienceAtCapacity,
  loadLiveMediaTransport,
} from "../server/live-transport";
import { P2P_VIEWER_LIMIT } from "../server/live-limits";

const SECRET = "synthetic-livekit-test-secret-0123456789abcdef";
const PRODUCTION = {
  NODE_ENV: "production",
  LIVEKIT_URL: "wss://circles-test.livekit.cloud",
  LIVEKIT_API_KEY: "APIsyntheticKey",
  LIVEKIT_API_SECRET: SECRET,
} as const;

describe("LiveKit SFU configuration", () => {
  it("is absent when every setting is blank, so P2P stays selected", () => {
    expect(loadLiveKitConfiguration({ NODE_ENV: "production" })).toBeNull();
    expect(
      loadLiveKitConfiguration({
        LIVEKIT_URL: "",
        LIVEKIT_API_KEY: "",
        LIVEKIT_API_SECRET: "",
      }),
    ).toBeNull();
  });

  it("parses a production LiveKit Cloud project with the default SFU cap", () => {
    expect(loadLiveKitConfiguration(PRODUCTION)).toEqual({
      url: "wss://circles-test.livekit.cloud",
      apiUrl: "https://circles-test.livekit.cloud",
      apiKey: "APIsyntheticKey",
      apiSecret: SECRET,
      viewerLimit: DEFAULT_LIVE_SFU_VIEWER_LIMIT,
    });
    expect(DEFAULT_LIVE_SFU_VIEWER_LIMIT).toBe(200);
  });

  it("rejects partial, insecure, credential-bearing or weak production settings", () => {
    const cases: Record<string, string>[] = [
      { ...PRODUCTION, LIVEKIT_API_SECRET: "" },
      { ...PRODUCTION, LIVEKIT_URL: "" },
      { ...PRODUCTION, LIVEKIT_URL: "ws://circles-test.livekit.cloud" },
      { ...PRODUCTION, LIVEKIT_URL: "https://circles-test.livekit.cloud" },
      {
        ...PRODUCTION,
        LIVEKIT_URL: "wss://user:pw@circles-test.livekit.cloud",
      },
      { ...PRODUCTION, LIVEKIT_URL: "wss://circles-test.livekit.cloud/rtc" },
      { ...PRODUCTION, LIVEKIT_URL: "wss://localhost:7880" },
      { ...PRODUCTION, LIVEKIT_URL: "ws://127.0.0.1:7880" },
      { ...PRODUCTION, LIVEKIT_API_SECRET: "too-short" },
      { ...PRODUCTION, LIVEKIT_API_KEY: "bad key" },
      { ...PRODUCTION, LIVE_SFU_VIEWER_LIMIT: "0" },
      { ...PRODUCTION, LIVE_SFU_VIEWER_LIMIT: "5001" },
      { ...PRODUCTION, LIVE_SFU_VIEWER_LIMIT: "2e2" },
    ];
    for (const env of cases) {
      expect(() => loadLiveKitConfiguration(env)).toThrow(
        LiveKitConfigurationError,
      );
    }
    try {
      loadLiveKitConfiguration({ ...PRODUCTION, LIVEKIT_API_SECRET: "short" });
    } catch (error) {
      expect(String(error)).not.toContain('short"');
      expect(String(error)).not.toContain(SECRET);
    }
  });

  it("accepts a loopback `livekit-server --dev` URL outside production only", () => {
    const dev = {
      NODE_ENV: "development",
      LIVEKIT_URL: "ws://127.0.0.1:7880",
      LIVEKIT_API_KEY: "devkey",
      LIVEKIT_API_SECRET: "secret",
      LIVE_SFU_VIEWER_LIMIT: "25",
    };
    expect(loadLiveKitConfiguration(dev)).toMatchObject({
      url: "ws://127.0.0.1:7880",
      apiUrl: "http://127.0.0.1:7880",
      viewerLimit: 25,
    });
  });

  it("derives room names and identities from database ids only", () => {
    expect(liveKitRoomName(42)).toBe("circles-live-42");
    expect(liveKitIdentity(7)).toBe("circles-user-7");
    expect(parseLiveKitRoomName("circles-live-42")).toBe(42);
    expect(parseLiveKitIdentity("circles-user-7")).toBe(7);
    for (const value of ["circles-live-0", "circles-live-x", "other-42", ""]) {
      expect(parseLiveKitRoomName(value)).toBeNull();
    }
    expect(parseLiveKitIdentity("circles-user-07")).toBeNull();
    expect(() => liveKitRoomName(0)).toThrow(LiveKitConfigurationError);
    expect(parseLiveSfuViewerLimit(undefined)).toBe(200);
  });
});

describe("LiveKit access tokens", () => {
  const config = loadLiveKitConfiguration(PRODUCTION)!;
  const verifier = new TokenVerifier(PRODUCTION.LIVEKIT_API_KEY, SECRET);

  it("grants the host camera and microphone and lets them see co-hosts", async () => {
    const now = Date.now();
    const credentials = await createLiveSfuCredentials({
      config,
      streamId: 9,
      userId: 3,
      hostId: 3,
      role: "host",
      generation: 4,
      now,
    });
    expect(credentials).toMatchObject({
      url: PRODUCTION.LIVEKIT_URL,
      room: "circles-live-9",
      identity: "circles-user-3",
      hostIdentity: "circles-user-3",
    });
    expect(JSON.stringify(credentials)).not.toContain(SECRET);
    const claims = await verifier.verify(credentials.token);
    expect(claims.sub).toBe("circles-user-3");
    expect(claims.attributes).toEqual({
      [LIVEKIT_ROLE_ATTRIBUTE]: "host",
      [LIVEKIT_GENERATION_ATTRIBUTE]: "4",
    });
    expect(claims.video).toMatchObject({
      room: "circles-live-9",
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canUpdateOwnMetadata: false,
      hidden: false,
    });
    expect(claims.video?.roomAdmin).toBeFalsy();
    expect(claims.video?.roomCreate).toBeFalsy();
    expect(claims.video?.canPublishSources).toEqual(["camera", "microphone"]);
    expect(Number(claims.exp) - Number(claims.nbf)).toBeLessThanOrEqual(
      LIVEKIT_TOKEN_TTL_SECONDS,
    );
    expect(Date.parse(credentials.expiresAt) - now).toBeLessThanOrEqual(
      LIVEKIT_TOKEN_TTL_SECONDS * 1000,
    );
  });

  it("makes viewers hidden, subscribe-only participants without data", async () => {
    const credentials = await createLiveSfuCredentials({
      config,
      streamId: 9,
      userId: 5,
      hostId: 3,
      role: "viewer",
      generation: 2,
    });
    expect(credentials.hostIdentity).toBe("circles-user-3");
    const claims = await verifier.verify(credentials.token);
    expect(claims.sub).toBe("circles-user-5");
    expect(claims.video).toMatchObject({
      room: "circles-live-9",
      roomJoin: true,
      canPublish: false,
      canSubscribe: true,
      canPublishData: false,
      hidden: true,
    });
    expect(claims.video?.canPublishSources ?? []).toEqual([]);
  });

  it("grants a co-host the same publish sources without room admin", async () => {
    const credentials = await createLiveSfuCredentials({
      config,
      streamId: 9,
      userId: 5,
      hostId: 3,
      role: "cohost",
      generation: 6,
    });
    const claims = await verifier.verify(credentials.token);
    expect(claims.attributes?.[LIVEKIT_ROLE_ATTRIBUTE]).toBe("cohost");
    expect(claims.video).toMatchObject({
      room: "circles-live-9",
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      hidden: false,
    });
    expect(claims.video?.roomAdmin).toBeFalsy();
    expect(claims.video?.canPublishSources).toEqual(["camera", "microphone"]);
  });

  it("never mints a host token for anyone but the host", async () => {
    await expect(
      createLiveSfuCredentials({
        config,
        streamId: 9,
        userId: 5,
        hostId: 3,
        role: "host",
        generation: 1,
      }),
    ).rejects.toThrow(LiveKitConfigurationError);
    await expect(
      createLiveSfuCredentials({
        config,
        streamId: 9,
        userId: 3,
        hostId: 3,
        role: "viewer",
        generation: 1,
      }),
    ).rejects.toThrow(LiveKitConfigurationError);
  });
});

describe("server-selected live media transport", () => {
  it("selects the SFU whenever LiveKit is configured, without requiring TURN", () => {
    const transport = loadLiveMediaTransport(PRODUCTION);
    expect(transport.kind).toBe("sfu");
    expect(transport.viewerLimit).toBe(200);
    expect(describeLiveMediaTransport(PRODUCTION)).toEqual({
      configured: true,
      kind: "sfu",
    });
    expect(isLiveAudienceAtCapacity(199, transport)).toBe(false);
    expect(isLiveAudienceAtCapacity(200, transport)).toBe(true);
  });

  it("keeps the TURN-backed P2P fallback and its four-viewer cap", () => {
    const env = {
      NODE_ENV: "production",
      TURN_SERVER_URLS: "turns:relay.example.test:5349?transport=tcp",
      TURN_SHARED_SECRET: "synthetic-test-only-turn-shared-secret",
    };
    const transport = loadLiveMediaTransport(env);
    expect(transport.kind).toBe("p2p");
    expect(transport.viewerLimit).toBe(P2P_VIEWER_LIMIT);
    expect(describeLiveMediaTransport(env)).toEqual({
      configured: true,
      kind: "p2p",
    });
  });

  it("fails production readiness without LiveKit or TURN instead of degrading", () => {
    expect(() => loadLiveMediaTransport({ NODE_ENV: "production" })).toThrow();
    expect(describeLiveMediaTransport({ NODE_ENV: "production" })).toEqual({
      configured: false,
      kind: null,
    });
    // A partial LiveKit setup never silently downgrades to P2P.
    expect(
      describeLiveMediaTransport({
        NODE_ENV: "production",
        LIVEKIT_URL: PRODUCTION.LIVEKIT_URL,
        TURN_SERVER_URLS: "turns:relay.example.test:5349?transport=tcp",
        TURN_SHARED_SECRET: "synthetic-test-only-turn-shared-secret",
      }),
    ).toEqual({ configured: false, kind: null });
    // Development without any relay is still the STUN-only P2P path, but is
    // not reported as a configured production transport.
    expect(describeLiveMediaTransport({ NODE_ENV: "development" })).toEqual({
      configured: false,
      kind: "p2p",
    });
  });
});
