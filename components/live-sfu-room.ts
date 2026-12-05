import { t } from "../lib/i18n";
/**
 * LiveKit SFU room wrapper shared by the web and native adapters.
 *
 * The adapters inject the loaded `livekit-client` module (on native after
 * `@livekit/react-native` registered its WebRTC globals), so this file never
 * imports a platform module and stays unit-testable with a fake room. It owns
 * only room mechanics: connect with adaptive streaming and dynacast, publish
 * the host's already-captured tracks with simulcast, follow the host's
 * subscribed tracks, connection quality, reconnects and disconnect reasons.
 * Authorization, heartbeats and teardown stay in live-media-session.ts.
 */

/** Exactly the join response's `sfu` object; never contains a server secret. */
export type LiveSfuCredentials = Readonly<{
  url: string;
  token: string;
  room: string;
  identity: string;
  hostIdentity: string;
  expiresAt: string;
}>;

export type LiveConnectionQuality =
  "excellent" | "good" | "poor" | "lost" | "unknown";

/** Why the SFU dropped this participant, in Circles terms. */
export type LiveSfuDisconnect =
  /** The host ended the stream (room deleted/closed by the server). */
  | "ended"
  /** The server removed this participant (revoked, blocked, expired). */
  | "removed"
  /** The same user joined again elsewhere (newer generation). */
  | "replaced"
  /** We disconnected on purpose. */
  | "client"
  /** Network loss the client could not recover from. */
  | "lost";

/** A subscribed host track as livekit-client exposes it. */
export type LiveSfuRemoteTrack = Readonly<{
  kind: string;
  mediaStreamTrack?: unknown;
  attach?: (element: unknown) => unknown;
  detach?: (element?: unknown) => unknown;
}>;

export type LiveSfuRemoteTracks = Readonly<{
  video: LiveSfuRemoteTrack | null;
  audio: LiveSfuRemoteTrack | null;
}>;

export type LiveSfuEvents = {
  onRemoteTracks(tracks: LiveSfuRemoteTracks): void;
  onReconnecting(): void;
  onReconnected(): void;
  onDisconnected(reason: LiveSfuDisconnect): void;
  onConnectionQuality(quality: LiveConnectionQuality): void;
};

export type LiveSfuConnection = {
  /** Host only: publish the captured camera and microphone tracks. */
  publish(tracks: readonly unknown[]): Promise<void>;
  disconnect(): Promise<void>;
};

type Listener = (...args: never[]) => void;

/** The structural subset of a livekit-client Room this wrapper drives. */
export type LiveKitRoomLike = {
  on(event: string, listener: Listener): unknown;
  removeAllListeners(event?: string): unknown;
  connect(
    url: string,
    token: string,
    options?: { autoSubscribe?: boolean },
  ): Promise<void>;
  disconnect(stopTracks?: boolean): Promise<void>;
  localParticipant: {
    identity?: string;
    publishTrack(
      track: unknown,
      options?: Record<string, unknown>,
    ): Promise<unknown>;
  };
};

/** The structural subset of the `livekit-client` module this wrapper needs. */
export type LiveKitClientModule = {
  Room: new (options: Record<string, unknown>) => LiveKitRoomLike;
  RoomEvent: Readonly<Record<string, string>>;
  DisconnectReason: Readonly<Record<string, number | string>>;
  Track: { Source: Readonly<Record<string, string>> };
  VideoPresets: Readonly<Record<string, unknown>>;
};

type LiveSfuRole = "host" | "viewer";

const QUALITIES = new Set<LiveConnectionQuality>([
  "excellent",
  "good",
  "poor",
  "lost",
  "unknown",
]);

function liveConnectionQuality(value: unknown): LiveConnectionQuality {
  return typeof value === "string" &&
    QUALITIES.has(value as LiveConnectionQuality)
    ? (value as LiveConnectionQuality)
    : "unknown";
}

/** Maps a LiveKit DisconnectReason to the Circles lifecycle outcome. */
export function liveSfuDisconnectFor(
  client: Pick<LiveKitClientModule, "DisconnectReason">,
  reason: unknown,
): LiveSfuDisconnect {
  const reasons = client.DisconnectReason;
  if (reason === reasons.CLIENT_INITIATED) return "client";
  if (reason === reasons.ROOM_DELETED || reason === reasons.ROOM_CLOSED)
    return "ended";
  if (reason === reasons.PARTICIPANT_REMOVED) return "removed";
  if (reason === reasons.DUPLICATE_IDENTITY) return "replaced";
  return "lost";
}

/** Accessible, plain-language label for the connection-quality indicator. */
export function liveConnectionQualityLabel(
  quality: LiveConnectionQuality,
): string {
  switch (quality) {
    case "excellent":
      return "Connection: excellent";
    case "good":
      return "Connection: good";
    case "poor":
      return t("live.connectionPoorVideoQualityMayDrop");
    case "lost":
      return t("live.connectionLostReconnecting");
    default:
      return "Connection: checking…";
  }
}

export function liveSfuRoomOptions(
  client: Pick<LiveKitClientModule, "VideoPresets">,
): Record<string, unknown> {
  const layers = [client.VideoPresets.h180, client.VideoPresets.h360].filter(
    (layer) => layer !== undefined,
  );
  return {
    // Viewers receive only the resolution their element needs, and the host
    // stops encoding layers no subscriber requests.
    adaptiveStream: true,
    dynacast: true,
    // Circles owns page/app lifecycle teardown (and the server end/leave).
    disconnectOnPageLeave: false,
    publishDefaults: {
      simulcast: true,
      ...(layers.length > 0 ? { videoSimulcastLayers: layers } : {}),
    },
  };
}

type TrackWithKind = { kind?: unknown };

/**
 * Connects one Circles participant. Resolves after the room is connected;
 * every later state change arrives through `events`.
 */
export async function connectLiveSfuRoom(
  client: LiveKitClientModule,
  credentials: LiveSfuCredentials,
  role: LiveSfuRole,
  events: LiveSfuEvents,
): Promise<LiveSfuConnection> {
  const room = new client.Room(liveSfuRoomOptions(client));
  const E = client.RoomEvent;
  let closed = false;
  let disposed = false;
  let video: LiveSfuRemoteTrack | null = null;
  let audio: LiveSfuRemoteTrack | null = null;
  const emitTracks = () => {
    if (!closed) events.onRemoteTracks({ video, audio });
  };
  const isHost = (participant: unknown): boolean =>
    !!participant &&
    typeof participant === "object" &&
    Reflect.get(participant, "identity") === credentials.hostIdentity;

  const on = (event: string | undefined, listener: Listener) => {
    if (event) room.on(event, listener);
  };
  on(E.TrackSubscribed, ((
    track: LiveSfuRemoteTrack,
    _pub: unknown,
    participant: unknown,
  ) => {
    // Only the host publishes; ignore anything else defensively.
    if (!isHost(participant)) return;
    if (track.kind === "video") video = track;
    else if (track.kind === "audio") audio = track;
    else return;
    emitTracks();
  }) as Listener);
  on(E.TrackUnsubscribed, ((
    track: LiveSfuRemoteTrack,
    _pub: unknown,
    participant: unknown,
  ) => {
    if (!isHost(participant)) return;
    if (track === video) video = null;
    else if (track === audio) audio = null;
    else return;
    emitTracks();
  }) as Listener);
  on(E.ParticipantDisconnected, ((participant: unknown) => {
    if (!isHost(participant)) return;
    video = null;
    audio = null;
    emitTracks();
  }) as Listener);
  on(E.Reconnecting, (() => {
    if (!closed) events.onReconnecting();
  }) as Listener);
  on(E.Reconnected, (() => {
    if (!closed) events.onReconnected();
  }) as Listener);
  on(E.ConnectionQualityChanged, ((quality: unknown, participant: unknown) => {
    if (closed || participant !== room.localParticipant) return;
    events.onConnectionQuality(liveConnectionQuality(quality));
  }) as Listener);
  on(E.Disconnected, ((reason: unknown) => {
    if (closed) return;
    closed = true;
    room.removeAllListeners();
    events.onDisconnected(liveSfuDisconnectFor(client, reason));
  }) as Listener);

  try {
    await room.connect(credentials.url, credentials.token, {
      autoSubscribe: role === "viewer",
    });
  } catch (error) {
    closed = true;
    room.removeAllListeners();
    await room.disconnect().catch(() => undefined);
    throw error;
  }

  return {
    async publish(tracks) {
      if (role !== "host") throw new Error("Only the host can publish.");
      for (const track of tracks) {
        if (closed) throw new Error("Live provider connection is closed.");
        const kind = (track as TrackWithKind).kind;
        if (kind !== "video" && kind !== "audio") continue;
        await room.localParticipant.publishTrack(track, {
          source:
            kind === "video"
              ? client.Track.Source.Camera
              : client.Track.Source.Microphone,
          ...(kind === "video" ? { simulcast: true } : {}),
        });
      }
    },
    async disconnect() {
      closed = true;
      room.removeAllListeners();
      if (disposed) return;
      disposed = true;
      // Circles stops its own captured tracks in stopTransport().
      await room.disconnect(false).catch(() => undefined);
    },
  };
}
