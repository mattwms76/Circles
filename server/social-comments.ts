/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, asc, eq, gt, or, sql, type SQL } from "drizzle-orm";

import { comments } from "../drizzle/schema";
import type { Comment } from "../shared/social";
import { recordCommentActivity } from "./activity-events";
import { publishRealtime } from "./realtime-bus";
import { notifyUserPush } from "./push-notifications";
import {
  canReadCircleContent,
  lockCircleAccessForProtectedRead,
  postRowOrThrow,
  SOCIAL_LEGACY_LIST_MAX_LIMIT,
  requireDb,
  toIso,
  displayProfileWithDb,
  socialPageLimit,
  mapBoundedDateIdPage,
  ensureProfileWithDb,
  assertPostAccessForProtectedMutation,
  assertNotBannedFromCircleParticipation,
} from "./social-core";
import type {
  CircleRole,
  SocialTransaction,
  CircleDateIdCursor,
  CursorPage,
} from "./social-core";
import {
  assertUserVisibleToViewer,
  notTakenDownSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { notMutedByViewerSql } from "./dm-safety-service";
import { apiError } from "./api-error";

export async function assertPostAccessForProtectedRead(
  tx: SocialTransaction,
  userId: number | null,
  postId: number,
) {
  const post = await postRowOrThrow(tx, postId);
  await assertUserVisibleToViewer(tx, userId, post.authorId, "Post not found");
  if (!post.circleId) {
    return { post, circle: null, role: null as CircleRole | null };
  }
  const { circle, role } = await lockCircleAccessForProtectedRead(
    tx,
    userId,
    post.circleId,
  );
  if (!canReadCircleContent(circle.privacy, role)) {
    apiError(
      "FORBIDDEN",
      "You must be an approved member to access this private circle",
    );
  }
  return { post, circle, role };
}

export async function listComments(
  userId: number | null,
  postId: number,
): Promise<Comment[]> {
  // Compatibility readers receive a bounded prefix only. The commentsPage cursor is the complete
  // reader so an old client cannot force unbounded rows, profile projections, or response bytes.
  const page = await listCommentsPage(userId, postId, {
    limit: SOCIAL_LEGACY_LIST_MAX_LIMIT,
  });
  return page.items;
}

export async function listCommentsPage(
  userId: number | null,
  postId: number,
  options: { cursor?: CircleDateIdCursor; limit?: number } = {},
): Promise<CursorPage<Comment, CircleDateIdCursor>> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    await assertPostAccessForProtectedRead(tx, userId, postId);
    const clauses: SQL[] = [
      eq(comments.postId, postId),
      viewerCanSeeUserSql(userId, comments.authorId),
      notTakenDownSql("comment", comments.id),
      notMutedByViewerSql(userId, comments.authorId),
    ];
    if (options.cursor) {
      const cursorCreatedAt = options.cursor.createdAtExact
        ? sql`${options.cursor.createdAtExact}::timestamptz`
        : options.cursor.createdAt;
      clauses.push(
        or(
          gt(comments.createdAt, cursorCreatedAt),
          and(
            eq(comments.createdAt, cursorCreatedAt),
            gt(comments.id, options.cursor.id),
          ),
        )!,
      );
    }
    const limit = socialPageLimit(options.limit);
    const rows = await tx
      .select({
        id: comments.id,
        authorId: comments.authorId,
        text: comments.text,
        createdAt: comments.createdAt,
        preciseCreatedAt: sql<string>`to_char(${comments.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(comments)
      .where(and(...clauses))
      .orderBy(asc(comments.createdAt), asc(comments.id))
      .limit(limit + 1);
    return mapBoundedDateIdPage(rows, limit, async (row) => ({
      id: row.id,
      author: await displayProfileWithDb(tx, row.authorId, userId),
      text: row.text,
      createdAt: toIso(row.createdAt),
    }));
  });
}

export async function createComment(
  userId: number,
  postId: number,
  text: string,
): Promise<Comment> {
  const db = await requireDb();
  await ensureProfileWithDb(db, userId);
  let notifyRecipientId: number | null = null;
  const row = await db.transaction(async (tx) => {
    const access = await assertPostAccessForProtectedMutation(
      tx,
      userId,
      postId,
    );
    await assertNotBannedFromCircleParticipation(
      tx,
      userId,
      access.post.circleId,
      access.role,
    );
    const created = await tx
      .insert(comments)
      .values({ authorId: userId, postId, text: text.trim() })
      .returning({
        id: comments.id,
        text: comments.text,
        createdAt: comments.createdAt,
      });
    const row = created[0];
    if (!row) apiError("INTERNAL_SERVER_ERROR", "Unable to create comment");
    const recorded = await recordCommentActivity(tx, {
      recipientId: access.post.authorId,
      actorId: userId,
      sourceId: row.id,
      postId,
      circleId: access.post.circleId,
    });
    // Push and realtime follow the activity row: no row (muted, opted out, own post) means no ping.
    if (recorded) notifyRecipientId = access.post.authorId;
    return row;
  });
  if (!row) apiError("INTERNAL_SERVER_ERROR", "Unable to create comment");
  if (notifyRecipientId !== null) {
    publishRealtime(notifyRecipientId, { type: "activity" });
    // One buzz per post per window, however many comments land on it.
    void notifyUserPush(
      notifyRecipientId,
      {
        title: "New comment",
        body: "Someone commented on your post.",
        data: { kind: "comment_on_your_post" },
      },
      { coalesce: { subject: `post:${postId}`, kind: "comment_on_your_post" } },
    );
  }
  return {
    id: row.id,
    author: await ensureProfileWithDb(db, userId),
    text: row.text,
    createdAt: toIso(row.createdAt),
  };
}
