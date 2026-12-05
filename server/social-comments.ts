/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, asc, eq, gt, or, sql, type SQL } from "drizzle-orm";

import { comments } from "../drizzle/schema";
import type { Comment } from "../shared/social";
import type { WriteResult } from "../shared/write-operations";
import {
  assertNewSocialWriteAccess,
  bestEffort,
  insertWriteReceipt,
  lockWriteOperation,
  lookupWriteReceipt,
  receiptFor,
  writePayloadHash,
} from "./social-write-receipts";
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

export async function createCommentOperation(
  userId: number,
  postId: number,
  text: string,
  clientCommentId?: string,
): Promise<WriteResult<Comment>> {
  text = text.trim();
  if (!text || text.length > 10_000)
    apiError(
      "BAD_REQUEST",
      "A comment needs at most 10000 UTF-16 units of text",
    );
  const db = await requireDb();
  const payloadHash = writePayloadHash("comment", userId, postId, text);
  let notifyRecipientId: number | null = null;
  const result = await db.transaction(async (tx) => {
    if (clientCommentId) {
      await lockWriteOperation(tx, userId, "comment", clientCommentId);
      const receipt = await lookupWriteReceipt(
        tx,
        userId,
        "comment",
        clientCommentId,
        payloadHash,
      );
      if (receipt) return { receipt };
    }
    await assertNewSocialWriteAccess(tx, userId);
    const access = await assertPostAccessForProtectedMutation(
      tx,
      userId,
      postId,
    );
    const author = await ensureProfileWithDb(tx, userId);
    const [row] = await tx
      .insert(comments)
      .values({ authorId: userId, postId, text })
      .returning({
        id: comments.id,
        text: comments.text,
        createdAt: comments.createdAt,
      });
    if (!row) apiError("INTERNAL_SERVER_ERROR", "Unable to create comment");
    const recorded = await recordCommentActivity(tx, {
      recipientId: access.post.authorId,
      actorId: userId,
      sourceId: row.id,
      postId,
      circleId: access.post.circleId,
    });
    if (clientCommentId)
      await insertWriteReceipt(
        tx,
        userId,
        "comment",
        clientCommentId,
        payloadHash,
        postId,
        row.id,
      );
    if (recorded) notifyRecipientId = access.post.authorId;
    return {
      receipt: receiptFor("comment", clientCommentId ?? "legacy", row.id),
      content: {
        id: row.id,
        author,
        text: row.text,
        createdAt: toIso(row.createdAt),
      },
    };
  });
  await bestEffort(async () => {
    if (notifyRecipientId === null) return;
    publishRealtime(notifyRecipientId, { type: "activity" });
    await notifyUserPush(notifyRecipientId, {
      title: "New comment",
      body: "Someone commented on your post.",
      data: { kind: "comment_on_your_post" },
    });
  });
  return result;
}

/** Legacy DTO compatibility; new producers settle commentOperation receipts even after revocation. */
export async function createComment(
  userId: number,
  postId: number,
  text: string,
  clientCommentId?: string,
): Promise<Comment> {
  const result = await createCommentOperation(
    userId,
    postId,
    text,
    clientCommentId,
  );
  if (result.content) return result.content;
  // This retry has settled. A current-authority projection is optional and cannot expose the old post.
  if (result.receipt.entityId !== null) {
    const content = await bestEffort(async () => {
      const db = await requireDb();
      return db.transaction(async (tx) => {
        await assertNewSocialWriteAccess(tx, userId);
        await assertPostAccessForProtectedRead(tx, userId, postId);
        const [row] = await tx
          .select({
            id: comments.id,
            text: comments.text,
            createdAt: comments.createdAt,
            authorId: comments.authorId,
          })
          .from(comments)
          .where(
            and(
              eq(comments.id, result.receipt.entityId!),
              eq(comments.postId, postId),
              viewerCanSeeUserSql(userId, comments.authorId),
              notTakenDownSql("comment", comments.id),
            ),
          )
          .limit(1);
        if (!row) return undefined;
        return {
          id: row.id,
          author: await displayProfileWithDb(tx, row.authorId, userId),
          text: row.text,
          createdAt: toIso(row.createdAt),
        };
      });
    });
    if (content) return content;
  }
  apiError(
    "CONFLICT",
    "The original comment is settled; reconcile its receipt before editing",
  );
}
