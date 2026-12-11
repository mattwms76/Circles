/**
 * Permanent deletion of removed posts at the end of their 90-day hold (migration 0060,
 * docs/phase1-safety.md). Run daily by server/maintenance-scheduler.ts.
 *
 * A removed post is due when its takedown is still held ("purgedAt" IS NULL), "purgeAfter" has
 * passed, and no appeal on its moderation case is pending. Each due post is purged in its own
 * transaction:
 *   - the takedown row is locked and re-checked (idempotent: purged, restored or newly appealed
 *     posts are skipped);
 *   - the post row is deleted (reactions, bookmarks, comments, shares, poster link and prompt link
 *     go with it by cascade; moderationCases."postId" and activity items are SET NULL, so cases,
 *     actions, appeals and the safety audit log survive);
 *   - its media and video poster are queued for physical deletion through mediaDeletionJobs,
 *     unless something else still uses them;
 *   - the takedown row is kept as a tombstone with "purgedAt" set (and the post's own comment
 *     takedowns, whose rows the cascade removed, are marked too);
 *   - a 'purge' row is written to safetyAdminActions with no admin (the system).
 *
 * Stories are not handled here: the runtime role may not delete stories, so the database's own
 * circles_stories.purge_expired_stories() applies the same hold to them.
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { comments, posts } from "../drizzle/schema";
import { contentTakedowns, safetyAdminActions } from "../drizzle/safety-schema";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { logWarning, errorKind } from "./log";
import { loadPostExtraMedia } from "./post-extra-media";
import { loadPostVideoPoster } from "./post-video-posters";
import {
  lockPostRemovalCases,
  removedContentHoldReady,
} from "./removed-content-hold";
import { releaseDeletedPostMedia } from "./social-posts";

type Db = CirclesDatabase | CirclesTransaction;

export const REMOVED_CONTENT_PURGE_NOTE = "retention_expired";
export const REMOVED_CONTENT_PURGE_DEFAULT_BATCH = 100;

/** SQL: no pending appeal exists on a moderation case for this post. */
function noPendingAppealSql(postId: unknown) {
  return sql`not exists (
    select 1
    from circles_app."moderationAppeals" as appeal
    join circles_app."moderationCases" as mod_case on mod_case.id = appeal."caseId"
    where appeal.status = 'pending'
      and (mod_case."postId" = ${postId} or mod_case."sourcePostId" = ${postId})
  )`;
}

/** Due removed posts, oldest deadline first. */
export async function selectDueRemovedPosts(
  db: Db,
  limit: number,
): Promise<{ takedownId: number; postId: number }[]> {
  if (!(await removedContentHoldReady(db))) return [];
  const rows = await db
    .select({
      takedownId: contentTakedowns.id,
      postId: contentTakedowns.targetId,
    })
    .from(contentTakedowns)
    .where(
      and(
        eq(contentTakedowns.targetType, "post"),
        isNull(contentTakedowns.purgedAt),
        sql`${contentTakedowns.purgeAfter} <= pg_catalog.now()`,
        noPendingAppealSql(contentTakedowns.targetId),
      ),
    )
    .orderBy(contentTakedowns.purgeAfter, contentTakedowns.id)
    .limit(limit);
  return rows;
}

export type PurgeOutcome = "purged" | "skipped";

/** Purges one removed post if it is still due. Safe to call twice. */
export async function purgeRemovedPost(
  tx: CirclesTransaction,
  takedownId: number,
): Promise<PurgeOutcome> {
  if (!(await removedContentHoldReady(tx))) return "skipped";
  // Discover without a lock, then match case -> appeal -> hold -> post. Post
  // DELETE clears case FKs; taking hold first would invert appeal/native locks.
  const [candidate] = await tx
    .select({
      postId: contentTakedowns.targetId,
      targetType: contentTakedowns.targetType,
    })
    .from(contentTakedowns)
    .where(eq(contentTakedowns.id, takedownId))
    .limit(1);
  if (!candidate || candidate.targetType !== "post") return "skipped";
  await lockPostRemovalCases(tx, candidate.postId);
  const locked = await tx
    .select({
      postId: contentTakedowns.targetId,
      targetType: contentTakedowns.targetType,
      purgedAt: contentTakedowns.purgedAt,
      due: sql<boolean>`(${contentTakedowns.purgeAfter} <= pg_catalog.now())`,
    })
    .from(contentTakedowns)
    .where(eq(contentTakedowns.id, takedownId))
    .limit(1)
    .for("update");
  const takedown = locked[0];
  // Restored (row gone), already purged, not a post, or not due: nothing to do.
  if (
    !takedown ||
    takedown.postId !== candidate.postId ||
    takedown.targetType !== "post" ||
    takedown.purgedAt !== null ||
    takedown.due !== true
  ) {
    return "skipped";
  }
  const postId = takedown.postId;
  // An appeal filed before the deadline keeps the post held until it is decided.
  const blocked = await tx.execute<{ blocked: boolean }>(
    sql`select not ${noPendingAppealSql(postId)} as blocked`,
  );
  if (blocked.rows[0]?.blocked === true) return "skipped";

  const postRows = await tx
    .select({ id: posts.id, media: posts.media })
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1)
    .for("update");
  const post = postRows[0];
  if (post) {
    // Read the poster, extra gallery photos, and comment ids before the cascade removes them.
    const [poster, extraMedia] = await Promise.all([
      loadPostVideoPoster(tx, post.id),
      loadPostExtraMedia(tx, post.id),
    ]);
    const commentRows = await tx
      .select({ id: comments.id })
      .from(comments)
      .where(eq(comments.postId, post.id));
    await tx.delete(posts).where(eq(posts.id, post.id));
    await releaseDeletedPostMedia(tx, post.media ?? null, "moderation_removed");
    await releaseDeletedPostMedia(tx, poster, "moderation_removed");
    for (const extra of extraMedia) {
      await releaseDeletedPostMedia(tx, extra, "moderation_removed");
    }
    const commentIds = commentRows.map((row) => row.id);
    if (commentIds.length > 0) {
      await tx
        .update(contentTakedowns)
        .set({ purgedAt: sql`pg_catalog.now()` })
        .where(
          and(
            eq(contentTakedowns.targetType, "comment"),
            inArray(contentTakedowns.targetId, commentIds),
            isNull(contentTakedowns.purgedAt),
          ),
        );
    }
  }
  await tx
    .update(contentTakedowns)
    .set({ purgedAt: sql`pg_catalog.now()` })
    .where(eq(contentTakedowns.id, takedownId));
  await tx.insert(safetyAdminActions).values({
    adminId: null,
    action: "purge",
    targetType: "post",
    targetId: postId,
    reportId: null,
    note: REMOVED_CONTENT_PURGE_NOTE,
  });
  return "purged";
}

/** One maintenance run: purges up to `limit` due posts, each in its own transaction. */
export async function purgeDueRemovedContent(
  db: CirclesDatabase,
  options: { limit?: number } = {},
): Promise<{
  purged: number;
  skipped: number;
  failed: number;
  schema: string;
}> {
  const counts = { purged: 0, skipped: 0, failed: 0, schema: "ready" };
  if (!(await removedContentHoldReady(db))) {
    return { ...counts, schema: "missing_0060" };
  }
  const limit = Math.max(
    1,
    Math.min(1_000, options.limit ?? REMOVED_CONTENT_PURGE_DEFAULT_BATCH),
  );
  const due = await selectDueRemovedPosts(db, limit);
  for (const item of due) {
    try {
      const outcome = await db.transaction((tx) =>
        purgeRemovedPost(tx, item.takedownId),
      );
      counts[outcome] += 1;
    } catch (error) {
      counts.failed += 1;
      logWarning("maintenance.removed_content_purge_failed", {
        kind: errorKind(error),
      });
    }
  }
  return counts;
}
