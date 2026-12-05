import { isIP } from "node:net";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import { liveProviderIdentity } from "../shared/live-provider-identity";

/**
 * Server-only LiveKit SFU configuration and access-token minting.
 *
 * The API secret never leaves this module: callers receive only the public
 * `wss:` URL and a short-lived, room-scoped JWT. Authorization (age space,
 * circle membership, host lease, generation) is decided by the existing live
 * handlers before a token is ever minted; LiveKit only enforces the grants.
 */

/** Join tokens only need to outlive the connect handshake; LiveKit refreshes connected sessions. */
export const LIVEKIT_TOKEN_TTL_SECONDS = 10 * 60;
export const DEFAULT_LIVE_SFU_VIEWER_LIMIT = 200;
const MAX_LIVE_SFU_VIEWER_LIMIT = 5_000;
const MIN_PRODUCTION_SECRET_BYTES = 32;
const MAX_LIVEKIT_URL_LENGTH = 256;
const LIVEKIT_ROOM_PREFIX = "circles-live-";
const LIVEKIT_IDENTITY_PREFIX = "circles-user-";
export const LIVEKIT_ROLE_ATTRIBUTE = "circles.role";
export const LIVEKIT_GENERATION_ATTRIBUTE = "circles.generation";

type LiveKitEnvironment = Readonly<{
  NODE_ENV?: string;
  LIVEKIT_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
  LIVE_SFU_VIEWER_LIMIT?: string;
}>;

export type LiveKitConfiguration = Readonly<{
  /** Public client signalling URL (wss:, or ws: on loopback outside production). */
  url: string;
  /** HTTPS origin for the server-side RoomService API derived from `url`. */
  apiUrl: string;
  apiKey: string;
  apiSecret: string;
  viewerLimit: number;
}>;

type LiveSfuRole = "host" | "viewer";

/** Exactly what a client receives. Never contains the API key or secret. */
export type LiveSfuCredentials = Readonly<{
  url: string;
  token: string;
  room: string;
  identity: string;
  hostIdentity: string;
  expiresAt: string;
}>;

export class LiveKitConfigurationError extends Error {
  constructor(message: string) {
    super(`LiveKit SFU configuration error: ${message}`);
    this.name = "LiveKitConfigurationError";
  }
}

function present(value: string | undefined): value is string {
  return value !== undefined && value !== "";
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host === "::1" ||
    (isIP(host) === 4 && host.startsWith("127."))
  );
}

function validateLiveKitUrl(value: string, production: boolean): URL {
  if (
    value.length > MAX_LIVEKIT_URL_LENGTH ||
    value !== value.trim() ||
    /[\u0000-\u001F\u007F\s]/.test(value)
  ) {
    throw new LiveKitConfigurationError(
      "LIVEKIT_URL must be a short URL without whitespace or control characters.",
    );
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new LiveKitConfigurationError("LIVEKIT_URL must be a valid URL.");
  }
  const loopback = isLoopbackHost(url.hostname);
  const secure = url.protocol === "wss:";
  const localDevelopment = url.protocol === "ws:" && loopback && !production;
  if (!secure && !localDevelopment) {
    throw new LiveKitConfigurationError(
      "LIVEKIT_URL must use wss:. Plain ws: is accepted only for a loopback development server.",
    );
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    throw new LiveKitConfigurationError(
      "LIVEKIT_URL must be an origin without credentials, path, query or fragment.",
    );
  }
  if (production && loopback) {
    throw new LiveKitConfigurationError(
      "production LIVEKIT_URL must not point at a loopback development server.",
    );
  }
  return url;
}

function validateApiKey(value: string): string {
  if (!/^[A-Za-z0-9_-]{3,128}$/.test(value)) {
    throw new LiveKitConfigurationError(
      "LIVEKIT_API_KEY must be a provider-issued key id (letters, digits, _ or -).",
    );
  }
  return value;
}

function validateApiSecret(value: string, production: boolean): string {
  if (value !== value.trim() || /[\u0000-\u001F\u007F]/.test(value)) {
    throw new LiveKitConfigurationError(
      "LIVEKIT_API_SECRET must not contain leading/trailing whitespace or control characters.",
    );
  }
  if (
    production &&
    Buffer.byteLength(value, "utf8") < MIN_PRODUCTION_SECRET_BYTES
  ) {
    throw new LiveKitConfigurationError(
      `production LIVEKIT_API_SECRET must be at least ${MIN_PRODUCTION_SECRET_BYTES} bytes of provider-generated entropy.`,
    );
  }
  return value;
}

/** Parses the SFU audience cap. Absent means the documented default. */
export function parseLiveSfuViewerLimit(value: string | undefined): number {
  if (!present(value)) return DEFAULT_LIVE_SFU_VIEWER_LIMIT;
  if (!/^[1-9]\d{0,4}$/.test(value)) {
    throw new LiveKitConfigurationError(
      `LIVE_SFU_VIEWER_LIMIT must be a whole number between 1 and ${MAX_LIVE_SFU_VIEWER_LIMIT}.`,
    );
  }
  const limit = Number(value);
  if (limit > MAX_LIVE_SFU_VIEWER_LIMIT) {
    throw new LiveKitConfigurationError(
      `LIVE_SFU_VIEWER_LIMIT must be a whole number between 1 and ${MAX_LIVE_SFU_VIEWER_LIMIT}.`,
    );
  }
  return limit;
}

/**
 * Returns null when LiveKit is entirely unconfigured (the P2P path is then
 * selected). A partial or unsafe configuration is an error rather than a
 * silent fallback, so an operator typo cannot quietly downgrade production.
 */
export function loadLiveKitConfiguration(
  env: LiveKitEnvironment = process.env as LiveKitEnvironment,
): LiveKitConfiguration | null {
  const production = env.NODE_ENV === "production";
  const url = env.LIVEKIT_URL;
  const apiKey = env.LIVEKIT_API_KEY;
  const apiSecret = env.LIVEKIT_API_SECRET;
  const configured = [url, apiKey, apiSecret].filter(present).length;
  if (configured === 0) return null;
  if (!present(url) || !present(apiKey) || !present(apiSecret)) {
    throw new LiveKitConfigurationError(
      "LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured together.",
    );
  }
  const parsed = validateLiveKitUrl(url, production);
  const apiUrl = `${parsed.protocol === "wss:" ? "https:" : "http:"}//${parsed.host}`;
  return Object.freeze({
    url: `${parsed.protocol}//${parsed.host}`,
    apiUrl,
    apiKey: validateApiKey(apiKey),
    apiSecret: validateApiSecret(apiSecret, production),
    viewerLimit: parseLiveSfuViewerLimit(env.LIVE_SFU_VIEWER_LIMIT),
  });
}

function assertPositiveId(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new LiveKitConfigurationError(`a positive ${label} is required.`);
  }
}

/** A host generation owns a room; replacement viewers cannot subscribe to old publication. */
export function liveKitRoomName(
  streamId: number,
  hostGeneration?: number,
): string {
  assertPositiveId(streamId, "stream id");
  if (hostGeneration !== undefined)
    assertPositiveId(hostGeneration, "host generation");
  return `${LIVEKIT_ROOM_PREFIX}${streamId}${hostGeneration === undefined ? "" : `-g${hostGeneration}`}`;
}

/** Legacy identity parser/formatter for upgrade tooling only; never minted by shipped joins. */
export function liveKitIdentity(userId: number): string {
  assertPositiveId(userId, "user id");
  return `${LIVEKIT_IDENTITY_PREFIX}${userId}`;
}

export function parseLiveKitRoomName(room: string): number | null {
  const match = /^circles-live-([1-9]\d{0,9})(?:-g[1-9]\d{0,9})?$/.exec(room);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : null;
}

export function parseLiveKitRoomGeneration(room: string): number | null {
  const match = /^circles-live-[1-9]\d{0,9}-g([1-9]\d{0,9})$/.exec(room);
  return match ? Number(match[1]) : null;
}

export function parseLiveKitIdentity(identity: string): number | null {
  const match = /^circles-user-([1-9]\d{0,9})$/.exec(identity);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * Mints a room-scoped token. Hosts may publish only camera and microphone;
 * viewers are hidden, subscribe-only participants with no data channel, so
 * one viewer can neither publish media nor learn who else is watching.
 */
export async function createLiveSfuCredentials(input: {
  config: LiveKitConfiguration;
  streamId: number;
  userId: number;
  hostId: number;
  role: LiveSfuRole;
  generation: number;
  hostGeneration?: number;
  now?: number;
}): Promise<LiveSfuCredentials> {
  assertPositiveId(input.generation, "media generation");
  const hostGeneration =
    input.hostGeneration ?? (input.role === "host" ? input.generation : 1);
  const room = liveKitRoomName(input.streamId, hostGeneration);
  const identity = liveProviderIdentity({
    streamId: input.streamId,
    userId: input.userId,
    role: input.role,
    generation: input.generation,
  });
  const hostIdentity = liveProviderIdentity({
    streamId: input.streamId,
    userId: input.hostId,
    role: "host",
    generation: hostGeneration,
  });
  if (
    (input.role === "host") !== (input.userId === input.hostId) ||
    (input.role === "host" && input.generation !== hostGeneration)
  ) {
    throw new LiveKitConfigurationError(
      "only the stream host may receive a publishing token.",
    );
  }
  const now = input.now ?? Date.now();
  if (!Number.isFinite(now)) {
    throw new LiveKitConfigurationError("a valid issue time is required.");
  }
  const token = new AccessToken(input.config.apiKey, input.config.apiSecret, {
    identity,
    ttl: LIVEKIT_TOKEN_TTL_SECONDS,
    attributes: {
      [LIVEKIT_ROLE_ATTRIBUTE]: input.role,
      [LIVEKIT_GENERATION_ATTRIBUTE]: String(input.generation),
    },
  });
  const host = input.role === "host";
  token.addGrant({
    room,
    roomJoin: true,
    roomCreate: false,
    roomAdmin: false,
    roomList: false,
    canPublish: host,
    canPublishSources: host ? [TrackSource.CAMERA, TrackSource.MICROPHONE] : [],
    canSubscribe: !host,
    canPublishData: false,
    canUpdateOwnMetadata: false,
    hidden: !host,
  });
  const jwt = await token.toJwt();
  return Object.freeze({
    url: input.config.url,
    token: jwt,
    room,
    identity,
    hostIdentity,
    expiresAt: new Date(
      (Math.floor(now / 1000) + LIVEKIT_TOKEN_TTL_SECONDS) * 1000,
    ).toISOString(),
  });
}
