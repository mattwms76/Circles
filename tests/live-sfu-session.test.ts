import { describe, expect, it, vi } from "vitest";

import {
  createLiveMediaSession,
  type LivePlatform,
} from "../components/live-media-session";
import type { LiveApi } from "../components/live-media-shared";
import {
  connectLiveSfuRoom,
  liveConnectionQualityLabel,
  liveSfuDisconnectFor,
  liveSfuRoomOptions,
  type LiveConnectionQuality,
  type LiveKitClientModule,
  type LiveSfuRemoteTracks,
} from "../components/live-sfu-room";

/**
 * Drives the real session and LiveKit room wrapper against a fake
 * livekit-client module, asserting the SFU lifecycle: publish once as host,
 * subscribe-only as viewer, no P2P signalling, reconnect and disconnect UX.
 */

const DisconnectReason = {
  UNKNOWN_REASON: 0,
  CLIENT_INITIATED: 1,
  DUPLICATE_IDENTITY: 2,
  PARTICIPANT_REMOVED: 4,
  ROOM_DELETED: 5,
  ROOM_CLOSED: 10,
} as const;

const RoomEvent = {
  TrackSubscribed: "trackSubscribed",
  TrackUnsubscribed: "trackUnsubscribed",
  ParticipantDisconnected: "participantDisconnected",
  Reconnecting: "reconnecting",
  Reconnected: "reconnected",
  ConnectionQualityChanged: "connectionQualityChanged",
  Disconnected: "disconnected",
} as const;

type FakeRoom = {
  options: Record<string, unknown>;
  connectArgs: unknown[] | null;
  published: { track: unknown; options: Record<string, unknown> }[];
  disconnects: unknown[];
  emit(event: string, ...args: unknown[]): void;
  localParticipant: {
    identity: string;
    publishTrack(
      track: unknown,
      options?: Record<string, unknown>,
    ): Promise<unknown>;
  };
};

function fakeLiveKit(options: { failConnect?: boolean } = {}) {
  const rooms: FakeRoom[] = [];
  class Room {
    options: Record<string, unknown>;
    connectArgs: unknown[] | null = null;
    published: FakeRoom["published"] = [];
    disconnects: unknown[] = [];
    listeners = new Map<string, ((...args: unknown[]) => void)[]>();
    localParticipant = {
      identity: "",
      publishTrack: async (
        track: unknown,
        publishOptions?: Record<string, unknown>,
      ) => {
        this.published.push({ track, options: publishOptions ?? {} });
        return {};
      },
    };
    constructor(roomOptions: Record<string, unknown>) {
      this.options = roomOptions;
      rooms.push(this as unknown as FakeRoom);
    }
    on(event: string, listener: (...args: unknown[]) => void) {
      this.listeners.set(event, [
        ...(this.listeners.get(event) ?? []),
        listener,
      ]);
      return this;
    }
    removeAllListeners() {
      this.listeners.clear();
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      for (const listener of this.listeners.get(event) ?? []) listener(...args);
    }
    async connect(...args: unknown[]) {
      this.connectArgs = args;
      if (options.failConnect)
        throw new Error("could not establish signal connection");
    }
    async disconnect(stopTracks?: boolean) {
      this.disconnects.push(stopTracks);
    }
  }
  const client = {
    Room,
    RoomEvent,
    DisconnectReason,
    Track: { Source: { Camera: "camera", Microphone: "microphone" } },
    VideoPresets: { h180: { width: 320 }, h360: { width: 640 } },
  } as unknown as LiveKitClientModule;
  return { client, rooms };
}

const SFU = {
  url: "wss://circles-test.livekit.cloud",
  token: "synthetic.jwt.token",
  room: "circles-live-7-g1",
  identity: "circles-viewer-7-1-10",
  hostIdentity: "circles-host-7-2-1",
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
};

function setup(options: { host?: boolean; failConnect?: boolean } = {}) {
  const host = options.host ?? false;
  const livekit = fakeLiveKit({ failConnect: options.failConnect });
  const statuses: string[] = [];
  const phases: string[] = [];
  const errors: string[] = [];
  const qualities: (LiveConnectionQuality | null)[] = [];
  const shown: (LiveSfuRemoteTracks | null)[] = [];
  const createConnection = vi.fn(() => {
    throw new Error("P2P must not be used in SFU mode");
  });
  const api = {
    live: {
      join: {
        mutate: vi.fn(async () => ({
          hostId: 2,
          generation: 10,
          hostGeneration: host ? 10 : 1,
          signalCursor: 0,
          transport: "sfu" as const,
          ice: null,
          sfu: host
            ? {
                ...SFU,
                identity: "circles-host-7-2-10",
                hostIdentity: "circles-host-7-2-10",
                room: "circles-live-7-g10",
              }
            : SFU,
        })),
      },
      relay: { query: vi.fn(async () => ({ ice: null })) },
      peerAuthority: { query: vi.fn(async () => ({ viewers: [] })) },
      leave: { mutate: vi.fn(async () => ({ success: true as const })) },
      end: { mutate: vi.fn(async () => ({ success: true as const })) },
      heartbeat: {
        mutate: vi.fn(async (_input: unknown) => ({ success: true as const })),
      },
      signals: { query: vi.fn(async () => []) },
      signal: { mutate: vi.fn(async () => ({ success: true as const })) },
    },
  };
  const videoTrack = { kind: "video", id: "camera" };
  const audioTrack = { kind: "audio", id: "mic" };
  const platform: LivePlatform<unknown> = {
    createConnection,
    iceConfigurationFor: () => ({ iceServers: [] }),
    toIceCandidate: (value) => value,
    toSessionDescription: (value) => value,
    acquireLocalStream: async () => ({ id: "local" }),
    streamTracks: () => [videoTrack, audioTrack],
    stopStream: vi.fn(),
    showLocalStream: vi.fn(),
    acceptRemoteStream: () => true,
    showRemoteStream: vi.fn(),
    registerTerminalTriggers: () => () => undefined,
    sfu: {
      loadClient: async () => livekit.client,
      showRemoteTracks: (tracks) => shown.push(tracks),
    },
  };
  const session = createLiveMediaSession<unknown>({
    api: api as unknown as LiveApi,
    streamId: 7,
    host,
    currentUserId: host ? 2 : 1,
    platform,
    callbacks: {
      onError: (message) => errors.push(message),
      onMediaPhaseChange: (change) => phases.push(change.phase),
    },
    setStatus: (message) => statuses.push(message),
    setConnectionQuality: (quality) => qualities.push(quality),
  });
  return {
    session,
    api,
    livekit,
    statuses,
    phases,
    errors,
    qualities,
    shown,
    createConnection,
    room: () => livekit.rooms[0]!,
    videoTrack,
    audioTrack,
  };
}

const hostParticipant = { identity: SFU.hostIdentity };

describe("LiveKit SFU host session", () => {
  it("captures, publishes once with simulcast, then sends the ready heartbeat", async () => {
    const ctx = setup({ host: true });
    await ctx.session.start();

    const room = ctx.room();
    expect(room.options).toMatchObject({
      adaptiveStream: true,
      dynacast: true,
      disconnectOnPageLeave: false,
      publishDefaults: { simulcast: true },
    });
    expect(room.connectArgs).toEqual([
      SFU.url,
      SFU.token,
      { autoSubscribe: false },
    ]);
    expect(room.published).toEqual([
      { track: ctx.videoTrack, options: { source: "camera", simulcast: true } },
      { track: ctx.audioTrack, options: { source: "microphone" } },
    ]);
    expect(ctx.api.live.heartbeat.mutate).toHaveBeenCalledWith({
      streamId: 7,
      ready: true,
      generation: 10,
    });
    expect(ctx.statuses.at(-1)).toBe("Live");
    expect(ctx.phases).toContain("ready");
    // No P2P peer connection, relay refresh or signalling in SFU mode.
    expect(ctx.createConnection).not.toHaveBeenCalled();
    expect(ctx.api.live.signals.query).not.toHaveBeenCalled();
    expect(ctx.api.live.signal.mutate).not.toHaveBeenCalled();
    expect(ctx.api.live.relay.query).not.toHaveBeenCalled();
    await ctx.session.stop();
    expect(room.disconnects).toEqual([false]);
  });

  it("reports reconnects and ends with an accessible message when the room is deleted", async () => {
    const ctx = setup({ host: true });
    await ctx.session.start();
    const room = ctx.room();
    room.emit(RoomEvent.Reconnecting);
    expect(ctx.statuses.at(-1)).toBe("Reconnecting live video…");
    room.emit(RoomEvent.Reconnected);
    expect(ctx.statuses.at(-1)).toBe("Live");
    room.emit(
      RoomEvent.ConnectionQualityChanged,
      "poor",
      room.localParticipant,
    );
    room.emit(RoomEvent.ConnectionQualityChanged, "excellent", {
      identity: "x",
    });
    expect(ctx.qualities).toEqual(["unknown", "poor"]);
    room.emit(RoomEvent.Disconnected, DisconnectReason.ROOM_DELETED);
    await vi.waitFor(() =>
      expect(ctx.errors).toContain("This live moment has ended."),
    );
    await ctx.session.stop();
  });
});

describe("LiveKit SFU viewer session", () => {
  it("subscribes without publishing and becomes ready on the host's video", async () => {
    const ctx = setup();
    await ctx.session.start();
    const room = ctx.room();
    expect(ctx.statuses).toContain("Connecting live video…");
    expect(ctx.statuses.at(-1)).toBe("Waiting for host video…");
    expect(room.connectArgs?.[2]).toEqual({ autoSubscribe: true });
    expect(room.published).toEqual([]);

    // A non-host track is ignored.
    room.emit(
      RoomEvent.TrackSubscribed,
      { kind: "video" },
      {},
      { identity: "circles-user-9" },
    );
    expect(ctx.shown).toEqual([]);

    const video = { kind: "video" };
    const audio = { kind: "audio" };
    room.emit(RoomEvent.TrackSubscribed, audio, {}, hostParticipant);
    room.emit(RoomEvent.TrackSubscribed, video, {}, hostParticipant);
    expect(ctx.shown.at(-1)).toEqual({ video, audio });
    expect(ctx.statuses.at(-1)).toBe("Live");
    expect(ctx.phases.at(-1)).toBe("ready");

    // Unpublishing within the same host generation drops back to waiting.
    room.emit(RoomEvent.TrackUnsubscribed, video, {}, hostParticipant);
    expect(ctx.statuses.at(-1)).toBe("Waiting for host video…");
    expect(ctx.phases.at(-1)).toBe("admitted");
    expect(ctx.createConnection).not.toHaveBeenCalled();
    expect(ctx.api.live.signals.query).not.toHaveBeenCalled();
    await ctx.session.stop();
  });

  it("shows a removal message when the server revokes the participant", async () => {
    const ctx = setup();
    await ctx.session.start();
    ctx
      .room()
      .emit(RoomEvent.Disconnected, DisconnectReason.PARTICIPANT_REMOVED);
    await vi.waitFor(() =>
      expect(ctx.errors).toContain(
        "You were disconnected from this live moment. Reopen it to try again.",
      ),
    );
    await ctx.session.stop();
  });

  it("rejoins one replacement host room after a DB-authorized heartbeat instead of falsely ending", async () => {
    const ctx = setup();
    await ctx.session.start();
    ctx.api.live.heartbeat.mutate.mockImplementation(async () => ({
      success: true as const,
      hostGeneration: 2,
    }));
    ctx.api.live.join.mutate.mockImplementationOnce(async () => ({
      hostId: 2,
      generation: 11,
      hostGeneration: 2,
      signalCursor: 0,
      transport: "sfu" as const,
      ice: null,
      sfu: {
        ...SFU,
        room: "circles-live-7-g2",
        identity: "circles-viewer-7-1-11",
        hostIdentity: "circles-host-7-2-2",
      },
    }));
    ctx.room().emit(RoomEvent.Disconnected, DisconnectReason.ROOM_DELETED);
    await vi.waitFor(() => expect(ctx.livekit.rooms).toHaveLength(2));
    expect(ctx.api.live.join.mutate).toHaveBeenCalledTimes(2);
    expect(ctx.api.live.leave.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 10,
    });
    const video = { kind: "video" };
    ctx.livekit.rooms[1]!.emit(
      RoomEvent.TrackSubscribed,
      video,
      {},
      { identity: "circles-host-7-2-2" },
    );
    expect(ctx.shown.at(-1)?.video).toBe(video);
    expect(ctx.errors).toEqual([]);
    expect(ctx.createConnection).not.toHaveBeenCalled();
    await ctx.session.stop();
    expect(ctx.api.live.leave.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 11,
    });
  });

  it("does not rejoin from a late old-room heartbeat after unmount/account boundary stop", async () => {
    const ctx = setup();
    await ctx.session.start();
    let resolveHeartbeat!: (result: {
      success: true;
      hostGeneration: number;
    }) => void;
    ctx.api.live.heartbeat.mutate.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveHeartbeat = resolve;
        }),
    );
    ctx.room().emit(RoomEvent.Disconnected, DisconnectReason.ROOM_DELETED);
    await ctx.session.stop();
    resolveHeartbeat({ success: true, hostGeneration: 2 });
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.api.live.join.mutate).toHaveBeenCalledTimes(1);
    expect(ctx.livekit.rooms).toHaveLength(1);
  });

  it("surfaces a failed SFU connection as an error instead of hanging", async () => {
    const ctx = setup({ failConnect: true });
    await ctx.session.start();
    expect(ctx.errors.length).toBeGreaterThan(0);
    expect(ctx.room().disconnects.length).toBe(1);
    await ctx.session.stop();
  });
});

describe("LiveKit room helpers", () => {
  const { client } = fakeLiveKit();

  it("maps disconnect reasons to Circles outcomes", () => {
    expect(
      liveSfuDisconnectFor(client, DisconnectReason.CLIENT_INITIATED),
    ).toBe("client");
    expect(liveSfuDisconnectFor(client, DisconnectReason.ROOM_DELETED)).toBe(
      "ended",
    );
    expect(liveSfuDisconnectFor(client, DisconnectReason.ROOM_CLOSED)).toBe(
      "ended",
    );
    expect(
      liveSfuDisconnectFor(client, DisconnectReason.PARTICIPANT_REMOVED),
    ).toBe("removed");
    expect(
      liveSfuDisconnectFor(client, DisconnectReason.DUPLICATE_IDENTITY),
    ).toBe("replaced");
    expect(liveSfuDisconnectFor(client, undefined)).toBe("lost");
  });

  it("labels connection quality for assistive technology", () => {
    expect(liveConnectionQualityLabel("excellent")).toBe(
      "Connection: excellent",
    );
    expect(liveConnectionQualityLabel("poor")).toMatch(/quality may drop/);
    expect(liveConnectionQualityLabel("unknown")).toBe("Connection: checking…");
  });

  it("enables simulcast layers only when presets exist", () => {
    expect(liveSfuRoomOptions(client)).toMatchObject({
      publishDefaults: {
        simulcast: true,
        videoSimulcastLayers: [{ width: 320 }, { width: 640 }],
      },
    });
  });

  it("refuses to publish from a viewer connection", async () => {
    const events = {
      onRemoteTracks: vi.fn(),
      onReconnecting: vi.fn(),
      onReconnected: vi.fn(),
      onDisconnected: vi.fn(),
      onConnectionQuality: vi.fn(),
    };
    const connection = await connectLiveSfuRoom(client, SFU, "viewer", events);
    await expect(connection.publish([{ kind: "video" }])).rejects.toThrow();
    await connection.disconnect();
    expect(events.onDisconnected).not.toHaveBeenCalled();
  });
});
