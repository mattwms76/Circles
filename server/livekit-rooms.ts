import { RoomServiceClient } from "livekit-server-sdk";
import {
  LIVEKIT_GENERATION_ATTRIBUTE,
  LIVEKIT_ROLE_ATTRIBUTE,
  liveKitIdentity,
  liveKitRoomName,
  parseLiveKitIdentity,
  type LiveKitConfiguration,
} from "./livekit-config";

/**
 * Server-side LiveKit room enforcement. Tokens alone cannot revoke an already
 * connected participant (LiveKit refreshes their token while connected), so
 * Circles removes participants whose database authority has gone: a stream
 * that ended, or a viewer who left, was blocked, lost circle membership or was
 * replaced by a newer generation. Every call is best-effort and bounded: an
 * SFU outage must never fail the database lifecycle that triggered it.
 */
export type LiveKitRoomService = Pick<
  RoomServiceClient,
  "deleteRoom" | "getParticipant" | "listParticipants" | "removeParticipant"
>;

export type LiveKitRoomServiceFactory = (
  config: LiveKitConfiguration,
) => LiveKitRoomService;

const LIVEKIT_ROOM_REQUEST_TIMEOUT_SECONDS = 5;
/** Host heartbeats arrive every five seconds; reconcile each room at most this often. */
export const LIVEKIT_RECONCILE_INTERVAL_MS = 15_000;
const MAX_TRACKED_RECONCILED_ROOMS = 1_024;

let roomServiceFactory: LiveKitRoomServiceFactory = (config) =>
  new RoomServiceClient(config.apiUrl, config.apiKey, config.apiSecret, {
    requestTimeout: LIVEKIT_ROOM_REQUEST_TIMEOUT_SECONDS,
  });

/** Test seam: replaces the RoomService client factory. Returns the previous one. */
export function setLiveKitRoomServiceFactory(
  factory: LiveKitRoomServiceFactory,
): LiveKitRoomServiceFactory {
  const previous = roomServiceFactory;
  roomServiceFactory = factory;
  return previous;
}

function logFailure(operation: string, error: unknown): void {
  // Never log tokens, secrets or provider bodies: the operation and error name suffice.
  console.warn(
    `[live] LiveKit ${operation} failed (${error instanceof Error ? error.name : "unknown"})`,
  );
}

function isNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = Reflect.get(error, "status");
  const code = Reflect.get(error, "code");
  return status === 404 || code === "not_found";
}

/** Disconnects every participant when the stream ends. */
export async function closeLiveKitRoom(
  config: LiveKitConfiguration,
  streamId: number,
): Promise<void> {
  try {
    await roomServiceFactory(config).deleteRoom(liveKitRoomName(streamId));
  } catch (error) {
    if (!isNotFound(error)) logFailure("deleteRoom", error);
  }
}

/** Disconnects one participant whose media authority has ended. */
export async function removeLiveKitParticipant(
  config: LiveKitConfiguration,
  streamId: number,
  userId: number,
): Promise<void> {
  try {
    await roomServiceFactory(config).removeParticipant(
      liveKitRoomName(streamId),
      liveKitIdentity(userId),
    );
  } catch (error) {
    if (!isNotFound(error)) logFailure("removeParticipant", error);
  }
}

/**
 * True when the identity is still (or again) connected to the room. A
 * `participant_left` webhook can describe an old connection after LiveKit has
 * already accepted a full reconnect for the same identity, so webhook-driven
 * lifecycle changes check presence first. Unknown (SFU unreachable) is
 * reported as connected: the heartbeat lease then remains the authority.
 */
export async function isLiveKitParticipantConnected(
  config: LiveKitConfiguration,
  streamId: number,
  userId: number,
): Promise<boolean> {
  try {
    await roomServiceFactory(config).getParticipant(
      liveKitRoomName(streamId),
      liveKitIdentity(userId),
    );
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    logFailure("getParticipant", error);
    return true;
  }
}

type LiveKitAuthority = Readonly<{
  hostId: number;
  hostGeneration: number;
  /** Current authorized viewer generations by user id. */
  viewers: ReadonlyMap<number, number>;
  /** Active co-host generations. Absent on older callers, which keep host-only rooms. */
  cohosts?: ReadonlyMap<number, number>;
}>;

/**
 * Pure decision: which connected identities no longer have authority. An
 * identity Circles did not mint, a stale generation, or a viewer outside the
 * current authority snapshot is removed. The host is kept only on its
 * current generation.
 */
export function liveKitIdentitiesToRemove(
  participants: readonly Readonly<{
    identity: string;
    attributes?: Readonly<Record<string, string>>;
  }>[],
  authority: LiveKitAuthority,
): string[] {
  const remove: string[] = [];
  for (const participant of participants) {
    const userId = parseLiveKitIdentity(participant.identity);
    const generation = Number(
      participant.attributes?.[LIVEKIT_GENERATION_ATTRIBUTE],
    );
    const cohostGeneration =
      userId === null ? undefined : authority.cohosts?.get(userId);
    // A removed co-host may still be an authorized viewer. Their connected
    // session keeps the publish grant until LiveKit disconnects them, so a
    // co-host attribute with no active seat is removed even when the viewer
    // generation still matches.
    if (
      authority.cohosts &&
      participant.attributes?.[LIVEKIT_ROLE_ATTRIBUTE] === "cohost" &&
      cohostGeneration === undefined
    ) {
      remove.push(participant.identity);
      continue;
    }
    const expected =
      userId === null
        ? undefined
        : userId === authority.hostId
          ? authority.hostGeneration
          : cohostGeneration !== undefined
            ? cohostGeneration
            : authority.viewers.get(userId);
    if (
      userId === null ||
      expected === undefined ||
      !Number.isSafeInteger(generation) ||
      // A newer generation may already be connecting after this snapshot; only
      // strictly older (replaced) or unknown sessions are removed.
      generation < expected
    ) {
      remove.push(participant.identity);
    }
  }
  return remove;
}

const lastReconciledAt = new Map<number, number>();

/** Throttle shared by every host heartbeat in this process. */
export function shouldReconcileLiveKitRoom(
  streamId: number,
  now = Date.now(),
): boolean {
  const previous = lastReconciledAt.get(streamId);
  if (previous !== undefined && now - previous < LIVEKIT_RECONCILE_INTERVAL_MS)
    return false;
  if (lastReconciledAt.size >= MAX_TRACKED_RECONCILED_ROOMS) {
    const oldest = lastReconciledAt.keys().next().value;
    if (oldest !== undefined) lastReconciledAt.delete(oldest);
  }
  lastReconciledAt.delete(streamId);
  lastReconciledAt.set(streamId, now);
  return true;
}

export function forgetLiveKitRoomReconciliation(streamId?: number): void {
  if (streamId === undefined) lastReconciledAt.clear();
  else lastReconciledAt.delete(streamId);
}

/** Removes every connected participant that the database no longer authorizes. */
export async function reconcileLiveKitRoom(
  config: LiveKitConfiguration,
  streamId: number,
  authority: LiveKitAuthority,
): Promise<string[]> {
  const room = liveKitRoomName(streamId);
  let service: LiveKitRoomService;
  let participants: Awaited<ReturnType<LiveKitRoomService["listParticipants"]>>;
  try {
    service = roomServiceFactory(config);
    participants = await service.listParticipants(room);
  } catch (error) {
    if (!isNotFound(error)) logFailure("listParticipants", error);
    return [];
  }
  const remove = liveKitIdentitiesToRemove(participants, authority);
  await Promise.all(
    remove.map((identity) =>
      service.removeParticipant(room, identity).catch((error: unknown) => {
        if (!isNotFound(error)) logFailure("removeParticipant", error);
      }),
    ),
  );
  return remove;
}
