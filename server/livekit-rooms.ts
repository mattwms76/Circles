import { RoomServiceClient } from "livekit-server-sdk";
import {
  liveProviderIdentity,
  parseLiveProviderIdentity,
  type LiveProviderParticipant,
} from "../shared/live-provider-identity";
import {
  LIVEKIT_GENERATION_ATTRIBUTE,
  LIVEKIT_ROLE_ATTRIBUTE,
  liveKitRoomName,
  type LiveKitConfiguration,
} from "./livekit-config";

export type LiveKitRoomService = Pick<
  RoomServiceClient,
  "deleteRoom" | "getParticipant" | "listParticipants" | "removeParticipant"
>;
export type LiveKitRoomServiceFactory = (
  config: LiveKitConfiguration,
) => LiveKitRoomService;
export const LIVEKIT_RECONCILE_INTERVAL_MS = 15_000;
export const MAX_LIVEKIT_PARTICIPANT_SNAPSHOT = 5_001;
const MAX_TRACKED_RECONCILED_ROOMS = 1_024;
let roomServiceFactory: LiveKitRoomServiceFactory = (config) =>
  new RoomServiceClient(config.apiUrl, config.apiKey, config.apiSecret, {
    requestTimeout: 5,
  });
export function setLiveKitRoomServiceFactory(
  factory: LiveKitRoomServiceFactory,
): LiveKitRoomServiceFactory {
  const previous = roomServiceFactory;
  roomServiceFactory = factory;
  return previous;
}
function logFailure(operation: string): void {
  console.warn(`[live] LiveKit ${operation} failed (provider_failure)`);
}
function isNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return (
    Reflect.get(error, "status") === 404 ||
    Reflect.get(error, "code") === "not_found"
  );
}

/** Worker primitive: failures propagate for durable retry; missing targets are idempotent success. */
export async function executeLiveKitCleanup(
  config: LiveKitConfiguration,
  target: { room: string; identity: string | null },
): Promise<void> {
  const service = roomServiceFactory(config);
  try {
    if (target.identity === null) await service.deleteRoom(target.room);
    else await service.removeParticipant(target.room, target.identity);
  } catch (error) {
    if (!isNotFound(error))
      throw new Error("Live provider cleanup unavailable.");
  }
}
export async function closeLiveKitRoom(
  config: LiveKitConfiguration,
  streamId: number,
): Promise<void> {
  try {
    await executeLiveKitCleanup(config, {
      room: liveKitRoomName(streamId),
      identity: null,
    });
  } catch {
    logFailure("deleteRoom");
  }
}
export async function removeLiveKitParticipant(
  config: LiveKitConfiguration,
  participant: LiveProviderParticipant & { hostGeneration: number },
): Promise<void> {
  try {
    await executeLiveKitCleanup(config, {
      room: liveKitRoomName(participant.streamId, participant.hostGeneration),
      identity: liveProviderIdentity(participant),
    });
  } catch {
    logFailure("removeParticipant");
  }
}
export async function isLiveKitParticipantConnected(
  config: LiveKitConfiguration,
  participant: LiveProviderParticipant & { hostGeneration: number },
): Promise<boolean> {
  try {
    await roomServiceFactory(config).getParticipant(
      liveKitRoomName(participant.streamId, participant.hostGeneration),
      liveProviderIdentity(participant),
    );
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    logFailure("getParticipant");
    return true;
  }
}
export type LiveKitParticipantSnapshot = Readonly<{
  identity: string;
  attributes?: Readonly<Record<string, string>>;
}>;
/** Call BEFORE database authority is read; never list after a stale authority snapshot. */
export async function listLiveKitParticipants(
  config: LiveKitConfiguration,
  streamId: number,
  hostGeneration: number,
): Promise<LiveKitParticipantSnapshot[]> {
  let participants: LiveKitParticipantSnapshot[];
  try {
    participants = await roomServiceFactory(config).listParticipants(
      liveKitRoomName(streamId, hostGeneration),
    );
  } catch (error) {
    if (isNotFound(error)) return [];
    throw new Error("Live provider listing unavailable.");
  }
  if (participants.length > MAX_LIVEKIT_PARTICIPANT_SNAPSHOT)
    throw new Error("Live provider participant bound exceeded.");
  return participants;
}
export type LiveKitAuthority = Readonly<{
  streamId: number;
  hostId: number;
  hostGeneration: number;
  viewers: ReadonlyMap<number, number>;
}>;
/** Exact targets only. A later join uses another identity, including when this snapshot had no viewer. */
export function liveKitIdentitiesToRemove(
  participants: readonly LiveKitParticipantSnapshot[],
  authority: LiveKitAuthority,
): string[] {
  return participants
    .filter((participant) => {
      const target = parseLiveProviderIdentity(participant.identity);
      if (!target || target.streamId !== authority.streamId) return true;
      const expected =
        target.role === "host" && target.userId === authority.hostId
          ? authority.hostGeneration
          : target.role === "viewer" && target.userId !== authority.hostId
            ? authority.viewers.get(target.userId)
            : undefined;
      return (
        expected === undefined ||
        target.generation !== expected ||
        participant.attributes?.[LIVEKIT_GENERATION_ATTRIBUTE] !==
          String(target.generation) ||
        participant.attributes?.[LIVEKIT_ROLE_ATTRIBUTE] !== target.role
      );
    })
    .map((participant) => participant.identity);
}
const lastReconciledAt = new Map<number, number>();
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
/** Low-level compatibility helper; shipped handlers use list-first durable reconciliation instead. */
export async function reconcileLiveKitRoom(
  config: LiveKitConfiguration,
  streamId: number,
  authority: LiveKitAuthority,
): Promise<string[]> {
  try {
    const remove = liveKitIdentitiesToRemove(
      await listLiveKitParticipants(config, streamId, authority.hostGeneration),
      authority,
    ).slice(0, 50);
    for (const identity of remove)
      await executeLiveKitCleanup(config, {
        room: liveKitRoomName(streamId, authority.hostGeneration),
        identity,
      }).catch(() => logFailure("removeParticipant"));
    return remove;
  } catch {
    logFailure("listParticipants");
    return [];
  }
}
