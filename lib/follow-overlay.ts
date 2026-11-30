/**
 * The Discover screen keeps a per-scope overlay of locally applied follow
 * results so a just-applied change renders ahead of the server. The overlay
 * must not shadow server truth forever: once fresh people data arrives, every
 * overlay entry that now agrees with its row is dropped. Entries that disagree
 * stay until the next refetch, because the row may predate the mutation.
 */
export type ScopedFollowValues = {
  scope: string;
  values: Record<number, boolean>;
};

export type FollowOverlayPersonRow = {
  id: number;
  isFollowing?: boolean;
};

export function pruneFollowOverlayAgainstPeople(
  current: ScopedFollowValues | null,
  peopleRows: readonly FollowOverlayPersonRow[],
): ScopedFollowValues | null {
  if (!current) return null;
  const serverByPersonId = new Map(
    peopleRows.map((person) => [person.id, person.isFollowing]),
  );
  const values = Object.fromEntries(
    Object.entries(current.values).filter(([personId, following]) => {
      const serverFollowing = serverByPersonId.get(Number(personId));
      return serverFollowing === undefined || serverFollowing !== following;
    }),
  );
  if (Object.keys(values).length === 0) return null;
  if (Object.keys(values).length === Object.keys(current.values).length) {
    return current;
  }
  return { scope: current.scope, values };
}
