import { describe, expect, it, vi } from "vitest";
import {
  connectLiveSfuRoom,
  type LiveKitClientModule,
} from "../components/live-sfu-room";
import {
  createLiveMediaSession,
  type LivePlatform,
} from "../components/live-media-session";
import type { LiveApi } from "../components/live-media-shared";

const credentials = {
  url: "ws://127.0.0.1:7880",
  token: "synthetic",
  room: "circles-live-7-g1",
  identity: "circles-host-7-1-1",
  hostIdentity: "circles-host-7-1-1",
  expiresAt: "2030-01-01T00:00:00Z",
};
function fakeClient(disconnectGate: Promise<void> = Promise.resolve()) {
  let room!: Room;
  class Room {
    listeners = new Map<string, (...args: unknown[]) => void>();
    localParticipant = {
      identity: credentials.identity,
      publishTrack: vi.fn(async () => {}),
    };
    connect = vi.fn(async () => {});
    disconnect = vi.fn(async () => {
      await disconnectGate;
    });
    on(event: string, listener: (...args: unknown[]) => void) {
      this.listeners.set(event, listener);
    }
    removeAllListeners() {
      this.listeners.clear();
    }
    constructor() {
      room = this;
    }
  }
  return {
    client: {
      Room,
      RoomEvent: { Disconnected: "disconnected" },
      DisconnectReason: { PARTICIPANT_REMOVED: 4 },
      Track: { Source: { Camera: "camera", Microphone: "microphone" } },
      VideoPresets: {},
    } as unknown as LiveKitClientModule,
    room: () => room,
  };
}
const events = () => ({
  onRemoteTracks: vi.fn(),
  onReconnecting: vi.fn(),
  onReconnected: vi.fn(),
  onDisconnected: vi.fn(),
  onConnectionQuality: vi.fn(),
});

describe("SFU deterministic local cleanup (Room double, not provider proof)", () => {
  it("drops event listeners on provider removal and forbids publication after closure", async () => {
    const fake = fakeClient();
    const sink = events();
    const connection = await connectLiveSfuRoom(
      fake.client,
      credentials,
      "host",
      sink,
    );
    fake.room().listeners.get("disconnected")?.(4);
    expect(fake.room().listeners.size).toBe(0);
    await expect(connection.publish([{ kind: "video" }])).rejects.toThrow(
      "closed",
    );
    expect(fake.room().localParticipant.publishTrack).not.toHaveBeenCalled();
    await connection.disconnect();
    await connection.disconnect();
    expect(fake.room().disconnect).toHaveBeenCalledTimes(1);
  });
  it("session stop stops capture immediately but drains provider disconnect before completion", async () => {
    let release!: () => void;
    const fake = fakeClient(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const stopStream = vi.fn();
    const api = {
      live: {
        join: {
          mutate: vi.fn(async () => ({
            hostId: 1,
            generation: 1,
            hostGeneration: 1,
            signalCursor: 0,
            transport: "sfu",
            sfu: credentials,
            ice: null,
          })),
        },
        heartbeat: { mutate: vi.fn(async () => ({ success: true })) },
        end: { mutate: vi.fn(async () => ({ success: true })) },
      },
    } as unknown as LiveApi;
    const platform: LivePlatform<object> = {
      createConnection: () => {
        throw new Error("P2P must not run in this fixture");
      },
      iceConfigurationFor: () => ({}),
      toIceCandidate: (value) => value,
      toSessionDescription: (value) => value,
      acquireLocalStream: async () => ({}),
      streamTracks: () => [{ kind: "video" }, { kind: "audio" }],
      stopStream,
      showLocalStream: vi.fn(),
      acceptRemoteStream: () => true,
      showRemoteStream: vi.fn(),
      registerTerminalTriggers: () => () => {},
      sfu: { loadClient: async () => fake.client, showRemoteTracks: vi.fn() },
    };
    const session = createLiveMediaSession({
      api,
      streamId: 7,
      host: true,
      currentUserId: 1,
      platform,
      callbacks: {},
      setStatus: vi.fn(),
    });
    await session.start();
    let completed = false;
    const stopped = session.stop().then(() => {
      completed = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(stopStream).toHaveBeenCalledTimes(1);
    expect(completed).toBe(false);
    release();
    await stopped;
    expect(completed).toBe(true);
    expect(fake.room().disconnect).toHaveBeenCalledTimes(1);
  });
});
