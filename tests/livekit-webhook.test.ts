import { createHash } from "node:crypto";
import { AccessToken } from "livekit-server-sdk";
import { describe, expect, it, vi } from "vitest";
import { loadLiveKitConfiguration } from "../server/livekit-config";
import {
  handleLiveKitWebhook,
  participantLeftFromEvent,
} from "../server/livekit-webhook";

const config = loadLiveKitConfiguration({
  LIVEKIT_URL: "ws://127.0.0.1:7880",
  LIVEKIT_API_KEY: "devkey",
  LIVEKIT_API_SECRET: "synthetic-webhook-secret-0123456789abcdef",
})!;

async function sign(body: string, secret = config.apiSecret) {
  const token = new AccessToken(config.apiKey, secret);
  token.sha256 = createHash("sha256").update(body).digest("base64");
  return token.toJwt();
}

function leftEvent(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    event: "participant_left",
    id: "EV_synthetic",
    createdAt: "1764590400",
    room: { name: "circles-live-12-g3" },
    participant: {
      identity: "circles-viewer-12-4-2",
      attributes: { "circles.role": "viewer", "circles.generation": "2" },
    },
    ...overrides,
  });
}

const noDatabase = vi.fn(async () => {
  throw new Error("the database must not be touched");
});

describe("LiveKit webhook", () => {
  it("is not served when LiveKit is unconfigured or misconfigured", async () => {
    const body = leftEvent();
    await expect(
      handleLiveKitWebhook(body, await sign(body), {
        loadConfiguration: () => null,
        database: noDatabase,
      }),
    ).resolves.toEqual({ status: 404 });
    await expect(
      handleLiveKitWebhook(body, await sign(body), {
        loadConfiguration: () => {
          throw new Error("partial");
        },
        database: noDatabase,
      }),
    ).resolves.toEqual({ status: 503 });
  });

  it("rejects missing, forged, or body-mismatched signatures", async () => {
    const body = leftEvent();
    const deps = { loadConfiguration: () => config, database: noDatabase };
    await expect(handleLiveKitWebhook(body, undefined, deps)).resolves.toEqual({
      status: 401,
    });
    await expect(
      handleLiveKitWebhook(
        body,
        await sign(body, "another-secret-value-0123456789abcdef"),
        deps,
      ),
    ).resolves.toEqual({ status: 401 });
    await expect(
      handleLiveKitWebhook(
        leftEvent({ room: { name: "circles-live-13" } }),
        await sign(body),
        deps,
      ),
    ).resolves.toEqual({ status: 401 });
    await expect(
      handleLiveKitWebhook({}, await sign(body), deps),
    ).resolves.toEqual({
      status: 401,
    });
    expect(noDatabase).not.toHaveBeenCalled();
  });

  it("acknowledges verified events it does not act on without a database read", async () => {
    const deps = { loadConfiguration: () => config, database: noDatabase };
    for (const body of [
      leftEvent({ event: "room_finished" }),
      leftEvent({ event: "participant_joined" }),
      leftEvent({ room: { name: "someone-elses-room" } }),
      leftEvent({
        participant: { identity: "circles-user-4", attributes: {} },
      }),
    ]) {
      await expect(
        handleLiveKitWebhook(body, await sign(body), deps),
      ).resolves.toEqual({ status: 200, outcome: "ignored" });
    }
    expect(noDatabase).not.toHaveBeenCalled();
  });

  it("parses generation-bound participant departures", () => {
    expect(participantLeftFromEvent(JSON.parse(leftEvent()))).toEqual({
      streamId: 12,
      userId: 4,
      role: "viewer",
      generation: 2,
      hostGeneration: 3,
    });
    expect(
      participantLeftFromEvent(
        JSON.parse(
          leftEvent({
            participant: {
              identity: "circles-user-4",
              attributes: { "circles.generation": "0" },
            },
          }),
        ),
      ),
    ).toBeNull();
  });
});
