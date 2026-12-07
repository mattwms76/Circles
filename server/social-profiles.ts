/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, desc, eq, lt, sql } from "drizzle-orm";

import { follows, profiles, users } from "../drizzle/schema";
import type { Profile } from "../shared/social";
import { INTEREST_IDS } from "../shared/onboarding";
import { isGeneratedProfileHandle } from "../shared/inbox-pagination";
import {
  requireDb,
  displayProfileWithDb,
  ensureProfileWithDb,
  findProfileWithDb,
  socialPageLimit,
  assertMediaOwnership,
  escapeSearchLikePattern,
} from "./social-core";
import type {
  Database,
  SocialTransaction,
  IdCursor,
  CursorPage,
} from "./social-core";
import { claimMediaOwnership } from "./social-posts";
import {
  assertUserVisibleToViewer,
  isUserVisibleToViewer,
  viewerCanSeeUserSql,
} from "./age-space";
import { apiError } from "./api-error";
import { isPostgresUniqueViolation } from "./db-errors";

export async function getDisplayProfile(userId: number): Promise<Profile> {
  const db = await requireDb();
  return displayProfileWithDb(db, userId);
}

export async function getDisplayProfileWithDb(
  db: Database | SocialTransaction,
  userId: number,
): Promise<Profile> {
  return displayProfileWithDb(db, userId);
}

export async function getProfile(userId: number): Promise<Profile> {
  const db = await requireDb();
  return ensureProfileWithDb(db, userId);
}

export async function findProfile(
  userId: number,
  viewerId: number | null,
): Promise<Profile | null> {
  const db = await requireDb();
  // Exact-id profile reads obey the same Teen/Adult separation as the directory.
  if (
    viewerId !== userId &&
    !(await isUserVisibleToViewer(db, viewerId, userId))
  )
    return null;
  return findProfileWithDb(db, userId, viewerId);
}

export async function listProfilesPage(
  viewerId: number | null,
  options: { search?: string; cursor?: IdCursor; limit?: number },
): Promise<CursorPage<Profile, IdCursor>> {
  const db = await requireDb();
  // Handles are stored without the "@", so searching "@maya" must match "maya".
  const term = options.search?.trim().replace(/^@+/, "").trim() || undefined;
  const limit = socialPageLimit(options.limit);

  /**
   * Ranking inputs remain inside this runtime-role query. It returns only public-profile IDs and
   * cursor validity; no private interests, score totals, or intermediate follow identities leave
   * PostgreSQL. The JSON CASE handles historic non-array values and DISTINCT plus the fixed
   * onboarding allowlist make duplicate or unknown JSON entries inert.
   */
  type RankedProfileRow = { userId: number | null; cursorValid: boolean };
  // Escape LIKE metacharacters so a search for "50%_off" matches that literal text.
  const searchNeedle = term ? `%${escapeSearchLikePattern(term)}%` : null;
  const cursorId = options.cursor?.id ?? null;
  const allowedInterests = sql.join(
    INTEREST_IDS.map((interest) => sql`${interest}`),
    sql`, `,
  );
  const rankedResult = await db.execute(
    sql`
      WITH scoped_profiles AS (
        SELECT
          candidate."userId" AS user_id,
          candidate.interests,
          EXISTS (
            SELECT 1
            FROM ${follows} AS direct_follow
            WHERE direct_follow."followerId" = ${viewerId}::integer
              AND direct_follow."followingId" = candidate."userId"
          ) AS already_followed
        FROM ${profiles} AS candidate
        WHERE (${viewerId}::integer IS NULL OR candidate."userId" <> ${viewerId}::integer)
          AND ${viewerCanSeeUserSql(viewerId, sql`candidate."userId"`)}
          AND (
            ${searchNeedle}::text IS NULL
            OR candidate.name ILIKE ${searchNeedle}::text
            OR candidate.handle ILIKE ${searchNeedle}::text
          )
      ),
      viewer_interests AS (
        SELECT DISTINCT viewer_interest.value AS interest
        FROM ${profiles} AS viewer_profile
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements_text(
          CASE
            WHEN pg_catalog.jsonb_typeof(viewer_profile.interests) = 'array'
              THEN viewer_profile.interests
            ELSE '[]'::jsonb
          END
        ) AS viewer_interest(value)
        WHERE viewer_profile."userId" = ${viewerId}::integer
          AND viewer_interest.value = ANY(ARRAY[${allowedInterests}]::text[])
      ),
      candidate_interests AS (
        SELECT DISTINCT scoped_profiles.user_id, candidate_interest.value AS interest
        FROM scoped_profiles
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements_text(
          CASE
            WHEN pg_catalog.jsonb_typeof(scoped_profiles.interests) = 'array'
              THEN scoped_profiles.interests
            ELSE '[]'::jsonb
          END
        ) AS candidate_interest(value)
        WHERE candidate_interest.value = ANY(ARRAY[${allowedInterests}]::text[])
      ),
      interest_scores AS (
        SELECT candidate_interests.user_id,
          pg_catalog.count(*)::integer AS shared_interest_count
        FROM candidate_interests
        INNER JOIN viewer_interests
          ON viewer_interests.interest = candidate_interests.interest
        GROUP BY candidate_interests.user_id
      ),
      two_hop_scores AS (
        SELECT second_hop."followingId" AS user_id,
          pg_catalog.count(DISTINCT first_hop."followingId")::integer AS two_hop_count
        FROM ${follows} AS first_hop
        INNER JOIN ${follows} AS second_hop
          ON second_hop."followerId" = first_hop."followingId"
        INNER JOIN scoped_profiles
          ON scoped_profiles.user_id = second_hop."followingId"
        WHERE first_hop."followerId" = ${viewerId}::integer
        GROUP BY second_hop."followingId"
      ),
      ranked AS (
        SELECT
          scoped_profiles.user_id,
          scoped_profiles.already_followed,
          (
            100 * COALESCE(interest_scores.shared_interest_count, 0)
            + 10 * LEAST(COALESCE(two_hop_scores.two_hop_count, 0), 9)
          )::integer AS relevance_score
        FROM scoped_profiles
        LEFT JOIN interest_scores
          ON interest_scores.user_id = scoped_profiles.user_id
        LEFT JOIN two_hop_scores
          ON two_hop_scores.user_id = scoped_profiles.user_id
      ),
      cursor_anchor AS (
        SELECT user_id, already_followed, relevance_score
        FROM ranked
        WHERE user_id = ${cursorId}::integer
      ),
      cursor_state AS (
        SELECT (
          ${cursorId}::integer IS NULL
          OR EXISTS (SELECT 1 FROM cursor_anchor)
        ) AS cursor_valid
      ),
      page AS (
        SELECT ranked.user_id, ranked.already_followed, ranked.relevance_score
        FROM ranked
        CROSS JOIN cursor_state
        WHERE cursor_state.cursor_valid
          AND (
            ${cursorId}::integer IS NULL
            OR EXISTS (
              SELECT 1
              FROM cursor_anchor
              WHERE ranked.already_followed > cursor_anchor.already_followed
                OR (
                  ranked.already_followed = cursor_anchor.already_followed
                  AND ranked.relevance_score < cursor_anchor.relevance_score
                )
                OR (
                  ranked.already_followed = cursor_anchor.already_followed
                  AND ranked.relevance_score = cursor_anchor.relevance_score
                  AND ranked.user_id > cursor_anchor.user_id
                )
            )
          )
        ORDER BY ranked.already_followed ASC, ranked.relevance_score DESC, ranked.user_id ASC
        LIMIT ${limit + 1}
      )
      SELECT
        page.user_id AS "userId",
        cursor_state.cursor_valid AS "cursorValid"
      FROM cursor_state
      LEFT JOIN page ON true
      ORDER BY page.already_followed ASC NULLS LAST,
        page.relevance_score DESC NULLS LAST,
        page.user_id ASC NULLS LAST
    `,
  );
  const rows = rankedResult.rows as RankedProfileRow[];
  if (!rows[0]?.cursorValid) {
    apiError(
      "BAD_REQUEST",
      "People recommendations changed. Refresh to continue.",
    );
  }
  const rankedIds = rows
    .map((row) => row.userId)
    .filter((userId): userId is number => Number.isSafeInteger(userId));
  const pageIds = rankedIds.slice(0, limit);
  const hasMore = rankedIds.length > limit;
  const lastId = pageIds[pageIds.length - 1];
  const items = await Promise.all(
    pageIds.map((userId) => findProfileWithDb(db, userId, viewerId)),
  );
  return {
    items: items.filter((profile): profile is Profile => profile !== null),
    nextCursor: hasMore && lastId ? { id: lastId } : null,
    hasMore,
  };
}

/**
 * The people who follow someone, or whom they follow, newest first. Follower counts are already
 * public, so any viewer who can see the profile can see the list; people the viewer cannot see
 * (blocks either way, or the other age space) are left out rather than shown as blanks.
 */
export async function listConnectionsPage(
  viewerId: number,
  targetUserId: number,
  kind: "followers" | "following",
  options: { cursor?: IdCursor; limit?: number },
): Promise<CursorPage<Profile, IdCursor>> {
  const db = await requireDb();
  if (viewerId !== targetUserId) {
    await assertUserVisibleToViewer(db, viewerId, targetUserId);
  }
  const limit = socialPageLimit(options.limit);
  const ownColumn =
    kind === "followers" ? follows.followingId : follows.followerId;
  const otherColumn =
    kind === "followers" ? follows.followerId : follows.followingId;
  const rows = await db
    .select({ followId: follows.id, userId: otherColumn })
    .from(follows)
    .where(
      and(
        eq(ownColumn, targetUserId),
        viewerCanSeeUserSql(viewerId, otherColumn),
        options.cursor ? lt(follows.id, options.cursor.id) : undefined,
      ),
    )
    .orderBy(desc(follows.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const profilesOnPage = await Promise.all(
    page.map((row) => findProfileWithDb(db, row.userId, viewerId)),
  );
  const last = page[page.length - 1];
  return {
    items: profilesOnPage.filter((p): p is Profile => p !== null),
    nextCursor: hasMore && last ? { id: last.followId } : null,
    hasMore,
  };
}

// operatorVerified is a source-owned public badge, not a profile draft field.
// Keep this input and the explicit profiles-only write whitelist independent
// from operator approval, authentication, provider verification and age records.
export async function updateProfile(
  userId: number,
  input: {
    name: string;
    handle: string;
    bio: string;
    avatar?: string;
    cover?: string;
  },
): Promise<Profile> {
  const db = await requireDb();
  await ensureProfileWithDb(db, userId);
  const current = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);
  if (!current[0]) apiError("INTERNAL_SERVER_ERROR", "Profile is unavailable");

  const handle = input.handle.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_.-]{2,48}$/.test(handle))
    apiError("BAD_REQUEST", "Invalid profile handle");
  if (
    isGeneratedProfileHandle(handle) &&
    handle !== current[0].handle.toLowerCase()
  )
    apiError("BAD_REQUEST", "The member- handle namespace is reserved");

  try {
    await db.transaction(async (tx) => {
      const upload = await assertMediaOwnership(tx, userId, input.avatar);
      const coverUpload = await assertMediaOwnership(tx, userId, input.cover);
      await tx
        .update(profiles)
        .set({
          name: input.name.trim(),
          handle,
          bio: input.bio.trim(),
          updatedAt: new Date(),
          ...(input.avatar !== undefined ? { avatar: input.avatar } : {}),
          ...(input.cover !== undefined ? { cover: input.cover } : {}),
        })
        .where(eq(profiles.userId, userId));
      await claimMediaOwnership(tx, upload);
      await claimMediaOwnership(tx, coverUpload);
    });
  } catch (error) {
    if (isPostgresUniqueViolation(error)) {
      apiError("CONFLICT", "That handle is already in use");
    }
    throw error;
  }

  return ensureProfileWithDb(db, userId);
}

export async function toggleFollow(
  userId: number,
  targetUserId: number,
  desiredFollowing?: boolean,
): Promise<{ following: boolean }> {
  if (userId === targetUserId)
    apiError("BAD_REQUEST", "You cannot follow yourself");
  const db = await requireDb();
  const target = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);
  if (!target.length) apiError("NOT_FOUND", "Profile not found");
  // Unfollowing is always allowed; following needs the same age space.
  if (desiredFollowing !== false)
    await assertUserVisibleToViewer(db, userId, targetUserId);

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: follows.id })
      .from(follows)
      .where(
        and(
          eq(follows.followerId, userId),
          eq(follows.followingId, targetUserId),
        ),
      )
      .limit(1);
    // Omitted desired state is the legacy toggle contract. Concurrent legacy retries converge on
    // the state observed by this transaction rather than throwing a unique-key error.
    const following = desiredFollowing ?? !existing.length;
    if (!following) {
      await tx
        .delete(follows)
        .where(
          and(
            eq(follows.followerId, userId),
            eq(follows.followingId, targetUserId),
          ),
        );
      return { following: false };
    }
    await tx
      .insert(follows)
      .values({ followerId: userId, followingId: targetUserId })
      .onConflictDoNothing({
        target: [follows.followerId, follows.followingId],
      });
    return { following: true };
  });
}

/** Removes someone from the caller's followers. They are not told and are not blocked. */
export async function removeFollower(
  userId: number,
  followerId: number,
): Promise<{ removed: boolean }> {
  if (userId === followerId) {
    apiError("BAD_REQUEST", "You cannot remove yourself");
  }
  const db = await requireDb();
  const removed = await db
    .delete(follows)
    .where(
      and(eq(follows.followerId, followerId), eq(follows.followingId, userId)),
    )
    .returning({ id: follows.id });
  return { removed: removed.length > 0 };
}
