import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { apiError } from "./api-error";
import { consumeRateLimit } from "./rate-limit";
import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import {
  circles,
  memberships,
  profiles,
  socialUploads,
  users,
} from "../drizzle/schema";
import { socialUploadReservations } from "../drizzle/media-upload-budget-schema";
import {
  stories,
  storiesInsertProjection,
  storyViews,
  storyViewsInsertProjection,
} from "../drizzle/stories-schema";
import { managedSocialMediaKeyFromUrl } from "../shared/media";
import {
  STORIES_UNAVAILABLE_MESSAGE,
  STORY_AUTHOR_LIMIT,
  type StoryAuthor,
  type StoryCreateInput,
  type StoryCreateResult,
  type StoryGroup,
  type StoryItem,
  type StoryWriteResult,
  type StoriesAuthorPage,
  type StoriesCursor,
  type StoriesRail,
} from "../shared/stories";
import { type CirclesDatabase, type CirclesTransaction } from "./db";
import { requireDb } from "./require-db";
import {
  circleInViewerSpaceSql,
  contentInViewerSpaceSql,
  isCircleSpaceVisibleToViewer,
  viewerAgeBand,
  viewerCanSeeUserSql,
  notTakenDownSql,
} from "./age-space";
import { isStoriesReady } from "./stories-readiness";
import { isMediaUploadBudgetReady } from "./media-upload-budget";
import { assertPlatformUploadSize } from "./platform-settings";
import { claimMediaOwnership } from "./social-service";
import {
  assertStoriesViewerScope,
  parseStoriesInput,
  storyCreateInput,
  storiesAuthorInput,
  storiesRailInput,
  storyWriteInput,
} from "./stories-input";

function fail(code: TRPCError["code"], message: string): never {
  throw new TRPCError({ code, message });
}
async function requireStoriesDb(): Promise<CirclesDatabase> {
  const db = await requireDb();
  if (!(await isStoriesReady(db)))
    fail("PRECONDITION_FAILED", STORIES_UNAVAILABLE_MESSAGE);
  return db;
}
const approvedRoles = ["owner", "moderator", "member"] as const;
const exactTime = (
  column: SQL | typeof stories.createdAt | typeof stories.expiresAt,
) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
async function serverTime(
  tx: CirclesDatabase | CirclesTransaction,
): Promise<string> {
  const result = await tx.execute(
    sql`SELECT to_char(pg_catalog.clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "serverTime" LIMIT 1`,
  );
  return String(result.rows[0]?.serverTime);
}
function activeStoryPredicate(): SQL {
  return and(
    isNull(stories.deletedAt),
    sql`${stories.expiresAt} > pg_catalog.clock_timestamp()`,
    notTakenDownSql("story", stories.id),
  )!;
}
/** Every circle story requires CURRENT approved membership, including publicly discoverable circles. */
function visibleStoryPredicate(viewerId: number): SQL {
  // Teen Space and Adult Space never mix: the author must be in the viewer's age space, and a
  // circle story needs a circle in that same space.
  return sql`(${viewerCanSeeUserSql(viewerId, stories.authorId)} AND ${contentInViewerSpaceSql(viewerId, stories.authorId, stories.createdAt, stories.space)} AND (${stories.circleId} IS NULL OR EXISTS (
    SELECT 1 FROM ${memberships}
    INNER JOIN ${circles} ON ${circles.id} = ${memberships.circleId}
    WHERE ${memberships.circleId} = ${stories.circleId}
      AND ${memberships.userId} = ${viewerId}
      AND ${memberships.role} IN ('owner', 'moderator', 'member')
      AND ${circleInViewerSpaceSql(viewerId, circles.space)} LIMIT 1
  )))`;
}
/**
 * Author identity for a story payload, resolved only when the viewer is allowed to see that
 * person. Story *items* are already filtered by `visibleStoryPredicate`, but the author object
 * was attached unconditionally and fell back to `users.name` — the private provider name that
 * profile reads deliberately refuse. Any signed-in user could therefore enumerate story author
 * ids and read the name, handle and avatar of blocked, suspended, or other-age-space users.
 *
 * Visibility is evaluated in the same round trip as the identity lookup, and an invisible author
 * is masked to a neutral member shape. Callers that need to distinguish the two cases (the
 * author page) check `visible` first.
 */
/**
 * Resolves a story author, reporting separately whether the viewer is allowed to see them.
 *
 * Story *items* are filtered by `visibleStoryPredicate`, but the author object was previously
 * attached unconditionally and fell back to `users.name` — the private provider name that profile
 * reads deliberately refuse. Any signed-in user could enumerate story author ids and read the
 * name, handle and avatar of blocked, suspended, or other-age-space users.
 *
 * Visibility is evaluated in the same round trip as the identity lookup. An invisible author is
 * masked to a neutral member shape; callers that must not confirm the account exists (the author
 * page) check `visible` and return not-found instead.
 */
async function resolveStoryAuthor(
  tx: CirclesTransaction,
  authorId: number,
  viewerId: number,
): Promise<{ author: StoryAuthor; visible: boolean }> {
  const [row] = await tx
    .select({
      id: users.id,
      userName: users.name,
      profileName: profiles.name,
      handle: profiles.handle,
      avatar: profiles.avatar,
      visible: sql<boolean>`${viewerCanSeeUserSql(viewerId, sql`${users.id}::integer`)}`,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(
      and(
        eq(users.id, authorId),
        // Metadata needs its own current visibility check even when no stories are visible.
        // As with exact-profile reads, self metadata remains available without initializing it.
        viewerId === authorId
          ? undefined
          : viewerCanSeeUserSql(viewerId, users.id),
      ),
    )
    .limit(1);
  // Explicitly false, never merely falsy: the real query always yields a boolean, and a fixture
  // that omits the column must not be read as "visible".
  const visible = row?.visible === true;
  if (!row || !visible) return { author: maskStoryAuthor(authorId), visible };
  return {
    author: {
      id: authorId,
      name: row.profileName?.trim() || row.userName?.trim() || "Circles member",
      handle: row.handle || `member-${authorId}`,
      avatar: row.avatar || null,
    },
    visible,
  };
}

/** Neutral shape for an author the viewer is not allowed to see. Carries no profile identity. */
function maskStoryAuthor(authorId: number): StoryAuthor {
  return {
    id: authorId,
    name: "Circles member",
    handle: `member-${authorId}`,
    avatar: null,
  };
}

/** Ascending parent lock order matches circle membership mutations; membership is re-read afterward. */
async function lockCandidateCircleParents(
  tx: CirclesTransaction,
  viewerId: number,
  authorIds: number[],
): Promise<number[]> {
  if (!authorIds.length) return [];
  const locked = await tx
    .select({ id: circles.id })
    .from(circles)
    .where(
      sql`EXISTS (
    SELECT 1 FROM ${stories} WHERE ${stories.circleId} = ${circles.id}
      AND ${inArray(stories.authorId, authorIds)} AND ${activeStoryPredicate()} LIMIT 1
  ) AND EXISTS (
    SELECT 1 FROM ${memberships} WHERE ${memberships.circleId} = ${circles.id}
      AND ${memberships.userId} = ${viewerId}
      AND ${memberships.role} IN ('owner', 'moderator', 'member') LIMIT 1
  )`,
    )
    .orderBy(asc(circles.id))
    .limit(authorIds.length * STORY_AUTHOR_LIMIT)
    .for("share");
  return locked.map((row) => row.id);
}
function lockedAudiencePredicate(circleIds: number[]): SQL {
  return circleIds.length
    ? sql`(${stories.circleId} IS NULL OR ${inArray(stories.circleId, circleIds)})`
    : isNull(stories.circleId);
}
async function lockApprovedCircle(
  tx: CirclesTransaction,
  viewerId: number,
  circleId: number,
  mode: "share" | "update",
): Promise<void> {
  const [circle] = await tx
    .select({ id: circles.id, space: circles.space })
    .from(circles)
    .where(eq(circles.id, circleId))
    .limit(1)
    .for(mode);
  const [membership] = await tx
    .select({ role: memberships.role })
    .from(memberships)
    .where(
      and(eq(memberships.circleId, circleId), eq(memberships.userId, viewerId)),
    )
    .limit(1);
  if (
    !circle ||
    !(await isCircleSpaceVisibleToViewer(tx, viewerId, circle.space)) ||
    !membership ||
    !approvedRoles.includes(membership.role as (typeof approvedRoles)[number])
  ) {
    fail("NOT_FOUND", "Story audience is unavailable");
  }
}

type RailRow = {
  authorId: number;
  count: number;
  watchedCount: number;
  latestAt: string;
};
async function railRows(
  tx: CirclesTransaction,
  viewerId: number,
  limit: number,
  cursor?: StoriesCursor,
  authorIds?: number[],
  lockedCircleIds?: number[],
): Promise<RailRow[]> {
  const conditions = [activeStoryPredicate(), visibleStoryPredicate(viewerId)];
  if (authorIds) conditions.push(inArray(stories.authorId, authorIds));
  if (lockedCircleIds)
    conditions.push(lockedAudiencePredicate(lockedCircleIds));
  const keyset = cursor
    ? sql`WHERE (grouped.latest_at, grouped.author_id) < (${cursor.latestAt}::timestamptz, ${cursor.authorId}::integer)`
    : sql``;
  const result = await tx.execute(sql`
    WITH grouped AS (
      SELECT ${stories.authorId} AS author_id,
        count(*)::integer AS total,
        count(${storyViews.storyId})::integer AS watched_count,
        max(${stories.createdAt}) AS latest_at
      FROM ${stories} LEFT JOIN ${storyViews}
        ON ${storyViews.storyId} = ${stories.id} AND ${storyViews.viewerId} = ${viewerId}
      WHERE ${and(...conditions)}
      GROUP BY ${stories.authorId}
    )
    SELECT author_id AS "authorId", total AS "count", watched_count AS "watchedCount",
      to_char(latest_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "latestAt"
    FROM grouped ${keyset} ORDER BY latest_at DESC, author_id DESC LIMIT ${limit}
  `);
  return result.rows as RailRow[];
}

type StoriesRailOptions = {
  viewerScope?: number | null;
  limit?: number;
  cursor?: StoriesCursor;
};
export async function getStoriesRail(
  viewerId: number | null,
  options: StoriesRailOptions = {},
): Promise<StoriesRail> {
  const input = parseStoriesInput(storiesRailInput, options);
  assertStoriesViewerScope(input.viewerScope, viewerId);
  const db = await requireDb();
  const ready = await isStoriesReady(db);
  if (!ready)
    return {
      viewerId,
      serverTime: new Date().toISOString(),
      ready: false,
      groups: [],
      nextCursor: null,
    };
  // Guests receive only capability and server clock, never author identities or content.
  if (viewerId === null)
    return {
      viewerId,
      serverTime: await serverTime(db),
      ready: true,
      groups: [],
      nextCursor: null,
    };
  return db.transaction(async (tx) => {
    const candidates = await railRows(
      tx,
      viewerId,
      input.limit + 1,
      input.cursor,
    );
    const page = candidates.slice(0, input.limit);
    const ids = page.map((row) => row.authorId);
    const lockedCircleIds = await lockCandidateCircleParents(tx, viewerId, ids);
    const current = ids.length
      ? await railRows(
          tx,
          viewerId,
          input.limit,
          undefined,
          ids,
          lockedCircleIds,
        )
      : [];
    const groups: StoryGroup[] = await Promise.all(
      current.map(async (row) => ({
        author: (await resolveStoryAuthor(tx, row.authorId, viewerId)).author,
        count: Number(row.count),
        watchedCount: Number(row.watchedCount),
        hasUnwatched: Number(row.watchedCount) < Number(row.count),
        latestAt: row.latestAt,
      })),
    );
    const last = page.at(-1);
    // Advance past consumed candidates even if a revocation omitted them after the parent lock.
    return {
      viewerId,
      serverTime: await serverTime(tx),
      ready: true,
      groups,
      nextCursor:
        candidates.length > input.limit && last
          ? { latestAt: last.latestAt, authorId: last.authorId }
          : null,
    };
  });
}

export async function getStoriesAuthor(
  viewerId: number,
  options: { viewerScope: number; authorId: number },
): Promise<StoriesAuthorPage> {
  const input = parseStoriesInput(storiesAuthorInput, options);
  assertStoriesViewerScope(input.viewerScope, viewerId);
  const db = await requireStoriesDb();
  return db.transaction(async (tx) => {
    // An author the viewer may not see must be indistinguishable from an author with no stories:
    // returning a masked-but-present author would confirm the account exists.
    const authorPage = await resolveStoryAuthor(tx, input.authorId, viewerId);
    if (!authorPage.visible) {
      fail("NOT_FOUND", "Story author is unavailable");
    }
    const lockedCircleIds = await lockCandidateCircleParents(tx, viewerId, [
      input.authorId,
    ]);
    const rows = await tx
      .select({
        id: stories.id,
        authorId: stories.authorId,
        circleId: stories.circleId,
        text: stories.text,
        media: stories.media,
        mediaType: stories.mediaType,
        createdAt: exactTime(stories.createdAt),
        expiresAt: exactTime(stories.expiresAt),
        watched: sql<boolean>`EXISTS (SELECT 1 FROM ${storyViews} WHERE ${storyViews.storyId} = ${stories.id} AND ${storyViews.viewerId} = ${viewerId} LIMIT 1)`,
      })
      .from(stories)
      .where(
        and(
          eq(stories.authorId, input.authorId),
          activeStoryPredicate(),
          visibleStoryPredicate(viewerId),
          lockedAudiencePredicate(lockedCircleIds),
        ),
      )
      .orderBy(asc(stories.createdAt), asc(stories.id))
      .limit(STORY_AUTHOR_LIMIT);
    return {
      viewerId,
      serverTime: await serverTime(tx),
      author: authorPage.author,
      items: rows as StoryItem[],
    };
  });
}

/** Canonical content hash excludes viewer affinity/operation identity and never stores draft text twice. */
export function storyPublicationPayloadHash(
  input: Pick<StoryCreateInput, "text" | "media" | "mediaType" | "circleId">,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        text: input.text.trim(),
        media: input.media ?? null,
        mediaType: input.mediaType,
        circleId: input.circleId ?? null,
      }),
    )
    .digest("hex");
}
async function lockStoryUpload(
  tx: CirclesTransaction,
  viewerId: number,
  input: StoryCreateInput,
) {
  if (!input.media) return undefined;
  const key = managedSocialMediaKeyFromUrl(input.media);
  if (!key) fail("BAD_REQUEST", "Use a canonical managed upload");
  const [upload] = await tx
    .select({
      id: socialUploads.id,
      userId: socialUploads.userId,
      storageKey: socialUploads.storageKey,
      url: socialUploads.url,
      mimeType: socialUploads.mimeType,
      bytes: socialUploads.bytes,
    })
    .from(socialUploads)
    .where(
      and(
        eq(socialUploads.userId, viewerId),
        eq(socialUploads.storageKey, key),
      ),
    )
    .limit(1)
    .for("update");
  if (
    !upload ||
    upload.userId !== viewerId ||
    upload.storageKey !== key ||
    upload.url !== input.media
  ) {
    fail("BAD_REQUEST", "Story upload is unavailable or incompatible");
  }
  if (
    input.mediaType === "video"
      ? upload.mimeType !== "video/mp4"
      : !["image/jpeg", "image/png", "image/webp"].includes(upload.mimeType)
  ) {
    fail("BAD_REQUEST", "Story upload is unavailable or incompatible");
  }
  // Same ordering as reclamation: metadata lock first, then reservation lock. Never resurrect an expired/discarded object.
  const [reservation] = await tx
    .select({
      userId: socialUploadReservations.userId,
      storageKey: socialUploadReservations.storageKey,
      url: socialUploadReservations.url,
      state: socialUploadReservations.state,
      metadataRecordedAt: socialUploadReservations.metadataRecordedAt,
    })
    .from(socialUploadReservations)
    .where(eq(socialUploadReservations.storageKey, key))
    .limit(1)
    .for("update");
  if (
    !reservation ||
    reservation.userId !== viewerId ||
    reservation.storageKey !== key ||
    reservation.url !== input.media ||
    reservation.state !== "recorded" ||
    !reservation.metadataRecordedAt
  ) {
    fail("BAD_REQUEST", "Story upload is unavailable or incompatible");
  }
  await assertPlatformUploadSize(tx, upload.bytes);
  return upload;
}

/** Request facade supplies a read-only durable session recheck; direct trusted callers need none. */
type StoryBeforeWrite = (tx: CirclesTransaction) => Promise<void>;

export async function createStory(
  viewerId: number,
  options: StoryCreateInput,
  beforeWrite?: StoryBeforeWrite,
): Promise<StoryCreateResult> {
  const input = parseStoriesInput(storyCreateInput, options);
  assertStoriesViewerScope(input.viewerScope, viewerId);
  const db = await requireStoriesDb();
  const payloadHash = storyPublicationPayloadHash(input);
  // Receipt reconciliation does not republish or expose circle content. It requires the same
  // author/session/payload, but not new audience or upload authority after a lost response.
  const priorReceipt = await db.transaction(
    async (tx): Promise<StoryCreateResult | null> => {
      const [receipt] = await tx
        .select({
          id: stories.id,
          payloadHash: stories.payloadHash,
          expiresAt: exactTime(stories.expiresAt),
        })
        .from(stories)
        .where(
          and(
            eq(stories.authorId, viewerId),
            eq(stories.operationId, input.operationId),
          ),
        )
        .limit(1);
      if (!receipt) return null;
      if (receipt.payloadHash !== payloadHash)
        fail(
          "CONFLICT",
          "Publication identifier was used with different content",
        );
      await beforeWrite?.(tx);
      return { viewerId, storyId: receipt.id, expiresAt: receipt.expiresAt };
    },
  );
  if (priorReceipt) return priorReceipt;
  // Check the optional ledger before entering a transaction; no undefined-relation error is caught in a tx.
  const mediaReady = input.media ? await isMediaUploadBudgetReady(db) : true;
  return db.transaction(async (tx) => {
    // Established order: circle parent, then author serialization, then upload metadata/ledger.
    if (input.circleId) {
      try {
        await lockApprovedCircle(tx, viewerId, input.circleId, "update");
      } catch (error) {
        if (!(error instanceof TRPCError) || error.code !== "NOT_FOUND")
          throw error;
        // A same-operation request can have committed while this caller waited for the
        // parent lock and the author then lost membership. This is still a receipt, not
        // authority to recreate the Story. Re-read after the lock before rejecting.
        const [receipt] = await tx
          .select({
            id: stories.id,
            payloadHash: stories.payloadHash,
            expiresAt: exactTime(stories.expiresAt),
          })
          .from(stories)
          .where(
            and(
              eq(stories.authorId, viewerId),
              eq(stories.operationId, input.operationId),
            ),
          )
          .limit(1);
        if (!receipt) throw error;
        if (receipt.payloadHash !== payloadHash)
          fail(
            "CONFLICT",
            "Publication identifier was used with different content",
          );
        await beforeWrite?.(tx);
        return { viewerId, storyId: receipt.id, expiresAt: receipt.expiresAt };
      }
    }
    const [actor] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, viewerId))
      .limit(1)
      .for("update");
    if (!actor) fail("UNAUTHORIZED", "Account is unavailable");
    const [existing] = await tx
      .select({
        id: stories.id,
        payloadHash: stories.payloadHash,
        deletedAt: stories.deletedAt,
        expiresAt: exactTime(stories.expiresAt),
      })
      .from(stories)
      .where(
        and(
          eq(stories.authorId, viewerId),
          eq(stories.operationId, input.operationId),
        ),
      )
      .limit(1);
    if (existing) {
      if (existing.payloadHash !== payloadHash)
        fail(
          "CONFLICT",
          "Publication identifier was used with different content",
        );
      // A tombstone/expired retry returns its original identity, never inserts or extends visibility.
      await beforeWrite?.(tx);
      return { viewerId, storyId: existing.id, expiresAt: existing.expiresAt };
    }
    // Publishing is a storage- and rail-visible write, so it is limited per person
    // like the other expensive member-driven writes.
    const budget = await consumeRateLimit({
      scope: "story-create",
      key: String(viewerId),
      limit: 30,
      windowMs: 60 * 60 * 1000,
    });
    if (!budget.allowed) {
      apiError(
        "TOO_MANY_REQUESTS",
        "Too many stories published. Try again later.",
      );
    }
    // All publications count, including soft-deleted tombstones. Deleting does not reset the rolling budget.
    const recent = await tx
      .select({ id: stories.id })
      .from(stories)
      .where(
        and(
          eq(stories.authorId, viewerId),
          sql`${stories.createdAt} > pg_catalog.clock_timestamp() - interval '24 hours'`,
        ),
      )
      .limit(STORY_AUTHOR_LIMIT);
    if (recent.length >= STORY_AUTHOR_LIMIT)
      fail("TOO_MANY_REQUESTS", "You can publish up to 30 stories in 24 hours");
    if (!mediaReady)
      fail("PRECONDITION_FAILED", "Story upload verification is unavailable");
    const upload = await lockStoryUpload(tx, viewerId, input);
    const target = storiesInsertProjection();
    await beforeWrite?.(tx);
    // Restricted projection prevents Drizzle from enumerating id/time/deletedAt under INSERT column ACLs.
    const [created] = await tx
      .insert(target)
      .values({
        authorId: viewerId,
        circleId: input.circleId ?? null,
        operationId: input.operationId,
        payloadHash,
        text: input.text,
        media: input.media ?? null,
        mediaType: input.mediaType,
        space: (await viewerAgeBand(tx, viewerId)) ?? undefined,
      })
      .returning({ id: stories.id, expiresAt: exactTime(stories.expiresAt) });
    if (!created) fail("INTERNAL_SERVER_ERROR", "Unable to publish story");
    await claimMediaOwnership(tx, upload);
    return { viewerId, storyId: created.id, expiresAt: created.expiresAt };
  });
}

export async function watchStory(
  viewerId: number,
  options: { viewerScope: number; storyId: number },
  beforeWrite?: StoryBeforeWrite,
): Promise<StoryWriteResult> {
  const input = parseStoriesInput(storyWriteInput, options);
  assertStoriesViewerScope(input.viewerScope, viewerId);
  const db = await requireStoriesDb();
  return db.transaction(async (tx) => {
    const [candidate] = await tx
      .select({ circleId: stories.circleId })
      .from(stories)
      .where(eq(stories.id, input.storyId))
      .limit(1);
    if (!candidate) fail("NOT_FOUND", "Story is unavailable");
    if (candidate.circleId)
      await lockApprovedCircle(tx, viewerId, candidate.circleId, "share");
    const [story] = await tx
      .select({ id: stories.id })
      .from(stories)
      .where(
        and(
          eq(stories.id, input.storyId),
          activeStoryPredicate(),
          visibleStoryPredicate(viewerId),
        ),
      )
      .limit(1)
      .for("share");
    if (!story) fail("NOT_FOUND", "Story is unavailable");
    await beforeWrite?.(tx);
    // The SELECT publication clock is checked AGAIN at the actual watched-row insertion boundary.
    const inserted = await tx.execute(sql`
      INSERT INTO ${storyViewsInsertProjection()} ("storyId", "viewerId")
      SELECT ${stories.id}, ${viewerId}::integer FROM ${stories}
      WHERE ${stories.id} = ${input.storyId} AND ${activeStoryPredicate()} AND ${visibleStoryPredicate(viewerId)}
      LIMIT 1 ON CONFLICT ("storyId", "viewerId") DO NOTHING
      RETURNING "storyId"
    `);
    if (!inserted.rows.length) {
      const [alreadyWatched] = await tx
        .select({ storyId: storyViews.storyId })
        .from(storyViews)
        .where(
          and(
            eq(storyViews.storyId, input.storyId),
            eq(storyViews.viewerId, viewerId),
          ),
        )
        .limit(1);
      if (!alreadyWatched) fail("NOT_FOUND", "Story is unavailable");
    }
    return { viewerId, storyId: input.storyId, success: true };
  });
}

export async function deleteStory(
  viewerId: number,
  options: { viewerScope: number; storyId: number },
  beforeWrite?: StoryBeforeWrite,
): Promise<StoryWriteResult> {
  const input = parseStoriesInput(storyWriteInput, options);
  assertStoriesViewerScope(input.viewerScope, viewerId);
  const db = await requireStoriesDb();
  return db.transaction(async (tx) => {
    const [story] = await tx
      .select({ id: stories.id, deletedAt: stories.deletedAt })
      .from(stories)
      .where(and(eq(stories.id, input.storyId), eq(stories.authorId, viewerId)))
      .limit(1)
      .for("update");
    if (!story) fail("NOT_FOUND", "Story is unavailable");
    await beforeWrite?.(tx);
    if (!story.deletedAt)
      await tx
        .update(stories)
        .set({ deletedAt: sql`pg_catalog.clock_timestamp()` })
        .where(
          and(
            eq(stories.id, input.storyId),
            eq(stories.authorId, viewerId),
            isNull(stories.deletedAt),
          ),
        );
    return { viewerId, storyId: input.storyId, success: true };
  });
}

/**
 * The author of a story that the viewer is allowed to report. A story that is removed, expired,
 * taken down, or not visible to the viewer is reported as not found, so the reply does not reveal
 * that the story exists.
 */
export async function storyReportSubject(
  db: CirclesDatabase,
  viewerId: number,
  storyId: number,
): Promise<number> {
  const rows = await db
    .select({ authorId: stories.authorId })
    .from(stories)
    .where(
      and(
        eq(stories.id, storyId),
        activeStoryPredicate(),
        visibleStoryPredicate(viewerId),
        notTakenDownSql("story", stories.id),
      ),
    )
    .limit(1);
  const story = rows[0];
  if (!story) fail("NOT_FOUND", "Story not found");
  return story.authorId;
}
