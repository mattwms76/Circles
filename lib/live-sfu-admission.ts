import type { LiveSfuCredentials } from "../components/live-sfu-room";
import { parseLiveProviderIdentity } from "../shared/live-provider-identity";

/** Checks the returned join capability; never reconstructs cleanup from a mutable actor. */
export function assertLiveSfuAdmission(
  credentials: LiveSfuCredentials,
  expected: {
    streamId: number;
    actorId: number | null;
    generation: number | null;
    hostId: number | null;
    hostGeneration: number | null;
    host: boolean;
  },
): void {
  const participant = parseLiveProviderIdentity(credentials.identity);
  const host = parseLiveProviderIdentity(credentials.hostIdentity);
  if (
    !participant ||
    !host ||
    host.role !== "host" ||
    participant.streamId !== expected.streamId ||
    host.streamId !== expected.streamId ||
    participant.userId !== expected.actorId ||
    participant.generation !== expected.generation ||
    participant.role !== (expected.host ? "host" : "viewer") ||
    host.userId !== expected.hostId ||
    host.generation !== expected.hostGeneration ||
    credentials.room !==
      `circles-live-${expected.streamId}-g${host.generation}` ||
    (expected.host && credentials.identity !== credentials.hostIdentity)
  )
    throw new Error(
      "Live provider admission does not match the current session.",
    );
}
