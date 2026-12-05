/** Immutable provider target. No title, email, or client-supplied identity participates. */
export type LiveProviderParticipant = Readonly<{
  streamId: number;
  userId: number;
  generation: number;
  role: "host" | "viewer";
}>;

export function liveProviderIdentity(target: LiveProviderParticipant): string {
  for (const value of [target.streamId, target.userId, target.generation]) {
    if (!Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647)
      throw new Error("Invalid live provider target.");
  }
  if (target.role !== "host" && target.role !== "viewer")
    throw new Error("Invalid live provider role.");
  return `circles-${target.role}-${target.streamId}-${target.userId}-${target.generation}`;
}

export function parseLiveProviderIdentity(
  identity: string,
): LiveProviderParticipant | null {
  const match =
    /^circles-(host|viewer)-([1-9]\d{0,9})-([1-9]\d{0,9})-([1-9]\d{0,9})$/.exec(
      identity,
    );
  if (!match) return null;
  const target: LiveProviderParticipant = {
    role: match[1] as "host" | "viewer",
    streamId: Number(match[2]),
    userId: Number(match[3]),
    generation: Number(match[4]),
  };
  try {
    return liveProviderIdentity(target) === identity ? target : null;
  } catch {
    return null;
  }
}
