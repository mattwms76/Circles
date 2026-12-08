/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, asc, eq, gt, or, sql, type SQL } from "drizzle-orm";

import { commentClientIds } from "../drizzle/comment-client-ids-schema";
import { comments } from "../drizzle/schema";
import { safetyReports } from "../drizzle/safety-schema";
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
} from "./social-core";
import type {
  CircleRole,
  SocialTransaction,
  CircleDateIdCursor,
  CursorPage,
} from "./social-core";
import {
  assertContentInViewerSpace,
  assertUserVisibleToViewer,
  notTakenDownSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { notMutedByViewerSql } from "./dm-safety-service";
import { apiError } from "./api-error";
import { assertCircleActivityAllowed } from "./circle-pause";
import { isValidClientMessageId } from "./social-message-rules";

export async function assertPostAccessForProtectedRead(
  tx: SocialTransaction,
  userId: number | null,
  postId: number,
) {
  const post = await postRowOrThrow(tx, postId);
  await assertUserVisibleToViewer(tx, userId, post.authorId, "Post not found");
  await assertContentInViewerSpace(tx, userId, post, "Post not found");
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
        updatedAt: comments.updatedAt,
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
      ...(commentWasEdited(row.createdAt, row.updatedAt)
        ? { edited: true }
        : {}),
    }));
  });
}

const EDIT_GRACE_MS = 60_000;

/** A comment counts as edited once its last change is more than a minute after it was posted. */
export function commentWasEdited(
  createdAt: Date | null | undefined,
  updatedAt: Date | null | undefined,
): boolean {
  if (!createdAt || !updatedAt) return false;
  return updatedAt.getTime() - createdAt.getTime() > EDIT_GRACE_MS;
}

/**
 * Author-only comment edit. Refused while the comment has an open report, so the reported words
 * stay what the reviewer sees.
 */
export async function editComment(
  userId: number,
  commentId: number,
  text: string,
): Promise<Comment> {
  const db = await requireDb();
  const next = text.trim();
  if (!next) apiError("BAD_REQUEST", "A comment cannot be empty");
  if (Array.from(next).length > 10_000) {
    apiError("BAD_REQUEST", "That comment is too long");
  }
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: comments.id,
        postId: comments.postId,
        authorId: comments.authorId,
        text: comments.text,
        createdAt: comments.createdAt,
      })
      .from(comments)
      .where(eq(comments.id, commentId))
      .limit(1);
    if (!row) apiError("NOT_FOUND", "Comment not found");
    if (row.authorId !== userId) {
      apiError("FORBIDDEN", "Only the author can edit this comment");
    }
    const access = await assertPostAccessForProtectedMutation(
      tx,
      userId,
      row.postId,
    );
    if (access.circle) assertCircleActivityAllowed(access.circle.paused);
    const [openReport] = await tx
      .select({ id: safetyReports.id })
      .from(safetyReports)
      .where(
        and(
          eq(safetyReports.targetType, "comment"),
          eq(safetyReports.targetId, commentId),
          eq(safetyReports.status, "open"),
        ),
      )
      .limit(1);
    if (openReport) {
      apiError(
        "CONFLICT",
        "This comment is under review and cannot be edited right now",
        "post_under_review",
      );
    }
    if (next === row.text) return { ...row, updatedAt: row.createdAt };
    const [saved] = await tx
      .update(comments)
      .set({ text: next, updatedAt: new Date() })
      .where(eq(comments.id, commentId))
      .returning({ updatedAt: comments.updatedAt });
    return { ...row, text: next, updatedAt: saved?.updatedAt ?? new Date() };
  });
  return {
    id: updated.id,
    author: await ensureProfileWithDb(db, userId),
    text: updated.text,
    createdAt: toIso(updated.createdAt),
    ...(commentWasEdited(updated.createdAt, updated.updatedAt)
      ? { edited: true }
      : {}),
  };
}

const COMMENT_CLIENT_RECHECK_MS = 60_000;
let commentClientIdsProbe: { ready: boolean; checkedAt: number } | null = null;

export function resetCommentClientIdProbe(): void {
  commentClientIdsProbe = null;
}

async function commentClientIdsReady(db: SocialTransaction): Promise<boolean> {
  const now = Date.now();
  if (commentClientIdsProbe?.ready) return true;
  if (
    commentClientIdsProbe &&
    now - commentClientIdsProbe.checkedAt < COMMENT_CLIENT_RECHECK_MS
  ) {
    return false;
  }
  const result = await db.execute<{ ready: boolean }>(sql`
    select pg_catalog.to_regclass('circles_app."commentClientIds"') is not null as ready
  `);
  const ready = result.rows[0]?.ready === true;
  commentClientIdsProbe = { ready, checkedAt: now };
  return ready;
}

type StoredComment = { id: number; text: string; createdAt: Date };

/**
 * A queued comment retries with the same client id. Same text returns the original comment;
 * different text is a conflict so a replay cannot overwrite it.
 */
export function commentClientReplay(
  existingText: string | null,
  text: string,
): "create" | "return" | "conflict" {
  if (existingText === null) return "create";
  return existingText === text ? "return" : "conflict";
}

async function findCommentByClientId(
  tx: SocialTransaction,
  userId: number,
  postId: number,
  clientCommentId: string,
): Promise<StoredComment | null> {
  const found = await tx
    .select({
      id: comments.id,
      text: comments.text,
      createdAt: comments.createdAt,
    })
    .from(commentClientIds)
    .innerJoin(comments, eq(comments.id, commentClientIds.commentId))
    .where(
      and(
        eq(commentClientIds.authorId, userId),
        eq(commentClientIds.postId, postId),
        eq(commentClientIds.clientCommentId, clientCommentId),
        eq(comments.authorId, userId),
        eq(comments.postId, postId),
      ),
    )
    .limit(1);
  return found[0] ?? null;
}

function rejectReusedCommentId(): never {
  apiError(
    "CONFLICT",
    "A client comment ID cannot be reused with different content",
  );
}

export async function createComment(
  userId: number,
  postId: number,
  text: string,
  clientCommentId?: string,
): Promise<Comment> {
  const trimmed = text.trim();
  const clientId = clientCommentId?.trim() || undefined;
  if (clientId && !isValidClientMessageId(clientId)) {
    apiError("BAD_REQUEST", "Invalid client comment ID");
  }
  const db = await requireDb();
  await ensureProfileWithDb(db, userId);
  let notifyRecipientId: number | null = null;
  const row = await db.transaction(async (tx) => {
    const access = await assertPostAccessForProtectedMutation(
      tx,
      userId,
      postId,
    );
    if (access.circle) assertCircleActivityAllowed(access.circle.paused);
    const receiptsReady = clientId ? await commentClientIdsReady(tx) : false;
    if (clientId && receiptsReady) {
      const prior = await findCommentByClientId(tx, userId, postId, clientId);
      if (prior) {
        if (commentClientReplay(prior.text, trimmed) !== "return") {
          rejectReusedCommentId();
        }
        return prior;
      }
    }
    const created = await tx
      .insert(comments)
      .values({ authorId: userId, postId, text: trimmed })
      .returning({
        id: comments.id,
        text: comments.text,
        createdAt: comments.createdAt,
      });
    const row = created[0];
    if (!row) apiError("INTERNAL_SERVER_ERROR", "Unable to create comment");
    if (clientId && receiptsReady) {
      const claimed = await tx
        .insert(commentClientIds)
        .values({
          authorId: userId,
          postId,
          clientCommentId: clientId,
          commentId: row.id,
        })
        .onConflictDoNothing()
        .returning({ commentId: commentClientIds.commentId });
      if (!claimed[0]) {
        await tx.delete(comments).where(eq(comments.id, row.id));
        const prior = await findCommentByClientId(tx, userId, postId, clientId);
        if (!prior || commentClientReplay(prior.text, trimmed) !== "return") {
          rejectReusedCommentId();
        }
        return prior;
      }
    }
    const recorded = await recordCommentActivity(tx, {
      recipientId: access.post.authorId,
      actorId: userId,
      sourceId: row.id,
      postId,
      circleId: access.post.circleId,
    });
    // Push and realtime follow the activity row: no row (muted, opted out, own post) means no ping.
    // A replay of the same client id returned above and does not notify again.
    if (recorded) notifyRecipientId = access.post.authorId;
    return row;
  });
  if (!row) apiError("INTERNAL_SERVER_ERROR", "Unable to create comment");
  if (notifyRecipientId !== null) {
    publishRealtime(notifyRecipientId, { type: "activity" });
    void notifyUserPush(notifyRecipientId, {
      title: "New comment",
      body: "Someone commented on your post.",
      data: { kind: "comment_on_your_post", postId: String(postId) },
    });
  }
  return {
    id: row.id,
    author: await ensureProfileWithDb(db, userId),
    text: row.text,
    createdAt: toIso(row.createdAt),
  };
}
