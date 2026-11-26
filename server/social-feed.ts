/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import {
  and,
  desc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { TRPCError } from "@trpc/server";
import {
  bookmarks,
  circles,
  follows,
  memberships,
  posts,
} from "../drizzle/schema";
import type { Post } from "../shared/social";
import { assertPostAccessForProtectedRead } from "./social-comments";
import {
  postOutputWithDb,
  requireDb,
  isApprovedCircleRole,
  membershipRoleWithDb,
  socialPageLimit,
  escapeSearchLikePattern,
} from "./social-core";
import type { Database, DateIdCursor, CursorPage } from "./social-core";
import {
  circleInViewerSpaceSql,
  contentInViewerSpaceSql,
  notTakenDownSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { notMutedByViewerSql } from "./dm-safety-service";

type FeedFilter = "for-you" | "following" | "circles" | "saved";

async function postOutputForProtectedRead(
  db: Database,
  viewerId: number | null,
  postId: number,
): Promise<Post | null> {
  try {
    return await db.transaction(async (tx) => {
      await assertPostAccessForProtectedRead(tx, viewerId, postId);
      return postOutputWithDb(tx, postId, viewerId);
    });
  } catch (error) {
    if (
      error instanceof TRPCError &&
      (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")
    ) {
      return null;
    }
    throw error;
  }
}

const FEED_PAGE_SIZE = 100;

const FEED_SCAN_BATCH_SIZE = 200;

const FEED_MAX_SCAN_BATCHES = 10;

export type FeedScanCursor = DateIdCursor & { createdAtExact?: string };

type FeedScanCandidate = FeedScanCursor & {
  circleId: number | null;
};

function feedScanCursorFromCandidate(
  candidate: FeedScanCandidate,
): FeedScanCursor {
  return {
    createdAt: candidate.createdAt,
    id: candidate.id,
    ...(candidate.createdAtExact
      ? { createdAtExact: candidate.createdAtExact }
      : {}),
  };
}

export type FeedPageOptions = {
  /** Exclusive compound cursor from the last returned post. */
  cursor?: FeedScanCursor;
  /** Optional bounded page size; omission preserves the historical 100-item array response. */
  limit?: number;
  /** Optional post-text search, normalized by the public router before use. */
  search?: string;
};

export function escapePostSearchLikePattern(value: string): string {
  return escapeSearchLikePattern(value);
}

export async function collectEligibleFeedPostIds(
  readPage: (cursor: FeedScanCursor | null) => Promise<FeedScanCandidate[]>,
  isEligible: (post: FeedScanCandidate) => Promise<boolean>,
  options: FeedPageOptions = {},
): Promise<number[]> {
  return (await collectEligibleFeedPage(readPage, isEligible, options)).items;
}

export type EligibleFeedPage = CursorPage<number, FeedScanCursor>;

export async function collectEligibleFeedPage(
  readPage: (cursor: FeedScanCursor | null) => Promise<FeedScanCandidate[]>,
  isEligible: (post: FeedScanCandidate) => Promise<boolean>,
  options: FeedPageOptions = {},
): Promise<EligibleFeedPage> {
  const eligiblePostIds: number[] = [];
  let cursor: FeedScanCursor | null = options.cursor ?? null;
  const pageSize = Math.min(
    Math.max(Math.floor(options.limit ?? FEED_PAGE_SIZE), 1),
    FEED_PAGE_SIZE,
  );
  let scannedBatches = 0;

  while (
    eligiblePostIds.length < pageSize &&
    scannedBatches < FEED_MAX_SCAN_BATCHES
  ) {
    scannedBatches += 1;
    const candidates = await readPage(cursor);
    if (!candidates.length) break;

    for (const [index, candidate] of candidates.entries()) {
      if (await isEligible(candidate)) {
        eligiblePostIds.push(candidate.id);
        if (eligiblePostIds.length === pageSize) {
          const hasMore =
            index < candidates.length - 1 ||
            candidates.length === FEED_SCAN_BATCH_SIZE;
          return {
            items: eligiblePostIds,
            nextCursor: hasMore ? feedScanCursorFromCandidate(candidate) : null,
            hasMore,
          };
        }
      }
    }

    if (candidates.length < FEED_SCAN_BATCH_SIZE) {
      return { items: eligiblePostIds, nextCursor: null, hasMore: false };
    }
    const oldestCandidate = candidates[candidates.length - 1];
    cursor = feedScanCursorFromCandidate(oldestCandidate);
  }

  return {
    items: eligiblePostIds,
    nextCursor: cursor,
    hasMore: cursor !== null,
  };
}

type AuthorizedFeedItem<Item> = {
  item: Item;
  cursor: FeedScanCursor;
};

export async function collectAuthorizedFeedPage<Item>(
  readPage: (cursor: FeedScanCursor | null) => Promise<FeedScanCandidate[]>,
  mapAuthorizedCandidate: (
    candidate: FeedScanCandidate,
  ) => Promise<Item | null>,
  options: FeedPageOptions = {},
): Promise<CursorPage<Item, FeedScanCursor>> {
  const pageSize = Math.min(
    Math.max(Math.floor(options.limit ?? FEED_PAGE_SIZE), 1),
    FEED_PAGE_SIZE,
  );
  const authorized: AuthorizedFeedItem<Item>[] = [];
  let scanCursor: FeedScanCursor | null = options.cursor ?? null;

  // SQL visibility filtering limits ordinary scans to public/currently-authorized rows. Keep
  // scanning only when a concurrent removal invalidates one between that selection and its
  // parent-lock recheck, so an invalidated row never becomes a continuation boundary.
  while (authorized.length < pageSize + 1) {
    const candidates = await readPage(scanCursor);
    if (!candidates.length) break;

    for (const candidate of candidates) {
      scanCursor = feedScanCursorFromCandidate(candidate);
      const item = await mapAuthorizedCandidate(candidate);
      if (item !== null) {
        authorized.push({
          item,
          cursor: feedScanCursorFromCandidate(candidate),
        });
        if (authorized.length === pageSize + 1) break;
      }
    }

    if (authorized.length === pageSize + 1) break;
    if (candidates.length < FEED_SCAN_BATCH_SIZE) break;
  }

  const page = authorized.slice(0, pageSize);
  const hasMore = authorized.length > pageSize;
  const last = page[page.length - 1];
  return {
    items: page.map(({ item }) => item),
    nextCursor: hasMore && last ? last.cursor : null,
    hasMore,
  };
}

function visibleFeedPostCondition(viewerId: number | null): SQL {
  const approvedMembership =
    viewerId === null
      ? sql`false`
      : sql`exists (
          select 1 from ${memberships}
          where ${memberships.circleId} = ${posts.circleId}
            and ${memberships.userId} = ${viewerId}
            and ${memberships.role} in ('owner', 'moderator', 'member')
        )`;
  return and(
    viewerCanSeeUserSql(viewerId, posts.authorId),
    contentInViewerSpaceSql(
      viewerId,
      posts.authorId,
      posts.createdAt,
      posts.space,
    ),
    notTakenDownSql("post", posts.id),
    or(
      isNull(posts.circleId),
      sql`exists (
        select 1 from ${circles}
        where ${circles.id} = ${posts.circleId}
          and ${circleInViewerSpaceSql(viewerId, circles.space)}
          and (${circles.privacy} = 'public' or ${approvedMembership})
      )`,
    ),
  )!;
}

export async function feed(
  viewerId: number | null,
  filter: FeedFilter,
  circleId?: number,
  authorId?: number,
  options: FeedPageOptions = {},
): Promise<Post[]> {
  const db = await requireDb();
  const clauses: SQL[] = [];

  if (circleId) clauses.push(eq(posts.circleId, circleId));
  if (authorId) clauses.push(eq(posts.authorId, authorId));
  // Muted people drop out of feeds, but stay reachable on their own profile.
  if (!authorId) clauses.push(notMutedByViewerSql(viewerId, posts.authorId));
  clauses.push(visibleFeedPostCondition(viewerId));

  if (filter === "following") {
    if (!viewerId) return [];
    const followRows = await db
      .select({ followingId: follows.followingId })
      .from(follows)
      .where(eq(follows.followerId, viewerId));
    if (!followRows.length) return [];
    clauses.push(
      inArray(
        posts.authorId,
        followRows.map((row) => row.followingId),
      ),
    );
  }

  if (filter === "circles") {
    if (!viewerId) return [];
    const membershipRows = await db
      .select({ circleId: memberships.circleId })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, viewerId),
          inArray(memberships.role, ["owner", "moderator", "member"]),
        ),
      );
    if (!membershipRows.length) return [];
    clauses.push(
      inArray(
        posts.circleId,
        membershipRows.map((row) => row.circleId),
      ),
    );
  }

  if (filter === "saved") {
    if (!viewerId) return [];
    const savedRows = await db
      .select({ postId: bookmarks.postId })
      .from(bookmarks)
      .where(eq(bookmarks.userId, viewerId));
    if (!savedRows.length) return [];
    clauses.push(
      inArray(
        posts.id,
        savedRows.map((row) => row.postId),
      ),
    );
  }

  const visiblePostIds = await collectEligibleFeedPostIds(
    async (cursor) => {
      const cursorClause = cursor
        ? cursor.createdAtExact
          ? or(
              lt(posts.createdAt, sql`${cursor.createdAtExact}::timestamptz`),
              and(
                eq(posts.createdAt, sql`${cursor.createdAtExact}::timestamptz`),
                lt(posts.id, cursor.id),
              ),
            )
          : or(
              lt(posts.createdAt, cursor.createdAt),
              and(
                eq(posts.createdAt, cursor.createdAt),
                lt(posts.id, cursor.id),
              ),
            )
        : null;
      const cursorClauses = cursorClause ? [...clauses, cursorClause] : clauses;
      return db
        .select()
        .from(posts)
        .where(cursorClauses.length ? and(...cursorClauses) : undefined)
        .orderBy(desc(posts.createdAt), desc(posts.id))
        .limit(FEED_SCAN_BATCH_SIZE);
    },
    async (post) => {
      if (!post.circleId) return true;
      const circleRows = await db
        .select({ id: circles.id, privacy: circles.privacy })
        .from(circles)
        .where(eq(circles.id, post.circleId))
        .limit(1);
      const circle = circleRows[0];
      if (!circle) return false;
      if (circle.privacy === "public") return true;
      return isApprovedCircleRole(
        await membershipRoleWithDb(db, viewerId, post.circleId),
      );
    },
    options,
  );

  const output = await Promise.all(
    visiblePostIds.map((postId) =>
      postOutputForProtectedRead(db, viewerId, postId),
    ),
  );
  return output.filter((post): post is Post => post !== null);
}

export async function feedPage(
  viewerId: number | null,
  filter: FeedFilter,
  circleId?: number,
  authorId?: number,
  options: FeedPageOptions = {},
): Promise<CursorPage<Post, FeedScanCursor>> {
  const db = await requireDb();
  const clauses: SQL[] = [];
  if (circleId) clauses.push(eq(posts.circleId, circleId));
  if (authorId) clauses.push(eq(posts.authorId, authorId));
  if (!authorId) clauses.push(notMutedByViewerSql(viewerId, posts.authorId));
  const search = options.search?.trim();
  if (search) {
    clauses.push(ilike(posts.text, `%${escapePostSearchLikePattern(search)}%`));
  }
  clauses.push(visibleFeedPostCondition(viewerId));

  if (filter === "following") {
    if (!viewerId) return { items: [], nextCursor: null, hasMore: false };
    const followRows = await db
      .select({ followingId: follows.followingId })
      .from(follows)
      .where(eq(follows.followerId, viewerId));
    if (!followRows.length)
      return { items: [], nextCursor: null, hasMore: false };
    clauses.push(
      inArray(
        posts.authorId,
        followRows.map((row) => row.followingId),
      ),
    );
  }
  if (filter === "circles") {
    if (!viewerId) return { items: [], nextCursor: null, hasMore: false };
    const membershipRows = await db
      .select({ circleId: memberships.circleId })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, viewerId),
          inArray(memberships.role, ["owner", "moderator", "member"]),
        ),
      );
    if (!membershipRows.length)
      return { items: [], nextCursor: null, hasMore: false };
    clauses.push(
      inArray(
        posts.circleId,
        membershipRows.map((row) => row.circleId),
      ),
    );
  }
  if (filter === "saved") {
    if (!viewerId) return { items: [], nextCursor: null, hasMore: false };
    const savedRows = await db
      .select({ postId: bookmarks.postId })
      .from(bookmarks)
      .where(eq(bookmarks.userId, viewerId));
    if (!savedRows.length)
      return { items: [], nextCursor: null, hasMore: false };
    clauses.push(
      inArray(
        posts.id,
        savedRows.map((row) => row.postId),
      ),
    );
  }

  // Unlike the legacy collectEligibleFeedPage array helper, this paged route selects only
  // visible candidates in SQL and keeps any cursor from a removal-raced candidate internal.
  const page = await collectAuthorizedFeedPage(
    async (cursor) => {
      const cursorClause = cursor
        ? cursor.createdAtExact
          ? or(
              lt(posts.createdAt, sql`${cursor.createdAtExact}::timestamptz`),
              and(
                eq(posts.createdAt, sql`${cursor.createdAtExact}::timestamptz`),
                lt(posts.id, cursor.id),
              ),
            )
          : or(
              lt(posts.createdAt, cursor.createdAt),
              and(
                eq(posts.createdAt, cursor.createdAt),
                lt(posts.id, cursor.id),
              ),
            )
        : null;
      const cursorClauses = cursorClause ? [...clauses, cursorClause] : clauses;
      const rows = await db
        .select({
          ...getTableColumns(posts),
          preciseCreatedAt: sql<string>`to_char(${posts.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        })
        .from(posts)
        .where(cursorClauses.length ? and(...cursorClauses) : undefined)
        .orderBy(desc(posts.createdAt), desc(posts.id))
        .limit(FEED_SCAN_BATCH_SIZE);
      return rows.map(({ preciseCreatedAt, ...post }) => ({
        ...post,
        ...(preciseCreatedAt ? { createdAtExact: preciseCreatedAt } : {}),
      }));
    },
    async (post) => postOutputForProtectedRead(db, viewerId, post.id),
    { ...options, limit: socialPageLimit(options.limit) },
  );
  return page;
}
