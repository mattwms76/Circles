/**
 * Connection-based people suggestions beyond onboarding: people followed by people you follow,
 * excluding anyone you already follow (or yourself). Uses only public profile fields.
 */
import { eq, sql } from "drizzle-orm";

import { follows } from "../drizzle/schema";
import type { Profile } from "../shared/social";
import { viewerCanSeeUserSql } from "./age-space";
import { requireDb } from "./require-db";
import { displayProfileWithDb, findProfileWithDb } from "./social-core";

export type PeopleSuggestion = {
  profile: Profile;
  /** How many of your follows also follow this person. */
  mutualFollows: number;
  reason: "shared_connections";
};

const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 30;
/** Over-fetch a little so age-space / block filtering still fills the page. */
const CANDIDATE_BUFFER = 3;

export async function listPeopleSuggestions(
  viewerId: number,
  requestedLimit: number = DEFAULT_LIMIT,
): Promise<PeopleSuggestion[]> {
  const db = await requireDb();
  const limit = Math.min(
    Math.max(Math.floor(requestedLimit) || DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );

  const followingRows = await db
    .select({ id: follows.followingId })
    .from(follows)
    .where(eq(follows.followerId, viewerId));
  if (!followingRows.length) return [];

  const friendIds = followingRows.map((row) => row.id);
  const excludeIds = [viewerId, ...friendIds];

  const secondDegree = await db.execute<{
    userId: number;
    mutualFollows: number;
  }>(sql`
    select f."followingId" as "userId", count(*)::int as "mutualFollows"
      from circles_app.follows f
     where f."followerId" in (${sql.join(
       friendIds.map((id) => sql`${id}`),
       sql`, `,
     )})
       and f."followingId" not in (${sql.join(
         excludeIds.map((id) => sql`${id}`),
         sql`, `,
       )})
       and ${viewerCanSeeUserSql(viewerId, sql`f."followingId"`)}
     group by f."followingId"
     order by count(*) desc, f."followingId" desc
     limit ${limit * CANDIDATE_BUFFER}
  `);

  const items: PeopleSuggestion[] = [];
  for (const row of secondDegree.rows) {
    // The SQL predicate above is the visibility gate. A missing profile row is skipped.
    const visible = await findProfileWithDb(db, row.userId, viewerId);
    if (!visible) continue;
    const profile = await displayProfileWithDb(db, row.userId, viewerId);
    items.push({
      profile,
      mutualFollows: row.mutualFollows,
      reason: "shared_connections",
    });
    if (items.length >= limit) break;
  }
  return items;
}

/** Pure helper for tests: ranks candidate ids by mutual count. */
export function rankPeopleSuggestionScores(
  scores: ReadonlyMap<number, number>,
  limit: number,
): number[] {
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
    .slice(0, limit)
    .map(([id]) => id);
}
