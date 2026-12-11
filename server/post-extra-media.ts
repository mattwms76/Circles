/**
 * Extra photos on a post (migration 0077). Entry points probe for the table first and behave
 * as if every post has only its primary media until it exists, like post video posters / alts.
 */
import { and, asc, eq, sql } from "drizzle-orm";

import {
  POST_EXTRA_MEDIA_MAX,
  postExtraMedia,
} from "../drizzle/post-extra-media-schema";
import { posts } from "../drizzle/schema";
import { isCanonicalManagedSocialMediaUrl } from "../shared/media";
import { notTakenDownSql } from "./age-space";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { assertMediaOwnership, type LockedManagedUpload } from "./social-core";
import { claimMediaOwnership } from "./social-posts";

type ExtraDatabase = CirclesDatabase | CirclesTransaction;

const MISSING_SCHEMA_RECHECK_MS = 60_000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

export function resetPostExtraMediaSchemaProbe(): void {
  readyProbe = null;
}

export async function postExtraMediaReady(db: ExtraDatabase): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select pg_catalog.to_regclass('circles_app."postExtraMedia"') is not null as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

/** Extra photo URLs for a post, ordered by position. Empty until the migration exists. */
export async function loadPostExtraMedia(
  db: ExtraDatabase,
  postId: number,
): Promise<string[]> {
  if (!(await postExtraMediaReady(db))) return [];
  const rows = await db
    .select({ media: postExtraMedia.media })
    .from(postExtraMedia)
    .where(eq(postExtraMedia.postId, postId))
    .orderBy(asc(postExtraMedia.position));
  return rows.map((row) => row.media);
}

/**
 * Attaches extra photos after the primary media was claimed. Refuses when the schema is missing
 * and extras were requested, so a publish never silently drops gallery photos.
 */
export async function attachPostExtraMedia(
  tx: CirclesTransaction,
  userId: number,
  postId: number,
  extras: readonly string[],
): Promise<void> {
  if (!extras.length) return;
  if (!(await postExtraMediaReady(tx))) {
    apiError("PRECONDITION_FAILED", "Multi-photo posts are not available yet");
  }
  if (extras.length > POST_EXTRA_MEDIA_MAX) {
    apiError("BAD_REQUEST", "Too many photos on this post");
  }
  const seen = new Set<string>();
  const uploads: LockedManagedUpload[] = [];
  for (const [index, raw] of extras.entries()) {
    const media = raw.trim();
    if (!isCanonicalManagedSocialMediaUrl(media)) {
      apiError("BAD_REQUEST", "Each extra photo must be a managed upload");
    }
    if (seen.has(media)) {
      apiError("BAD_REQUEST", "Duplicate photo on this post");
    }
    seen.add(media);
    const upload = await assertMediaOwnership(tx, userId, media);
    if (!upload) {
      apiError("BAD_REQUEST", "Each extra photo must be a managed upload");
    }
    if (!upload.mimeType.startsWith("image/")) {
      apiError("BAD_REQUEST", "Extra post media must be photos");
    }
    uploads.push(upload);
    await tx.insert(postExtraMedia).values({
      postId,
      position: index + 1,
      media,
    });
  }
  for (const upload of uploads) {
    await claimMediaOwnership(tx, upload);
  }
}

/** Replaces extras when editing is later supported; currently used by delete/cleanup paths. */
export async function clearPostExtraMedia(
  tx: CirclesTransaction,
  postId: number,
): Promise<void> {
  if (!(await postExtraMediaReady(tx))) return;
  await tx.delete(postExtraMedia).where(eq(postExtraMedia.postId, postId));
}

/** Any post (taken down or not) still referencing this upload as an extra gallery photo. */
export async function hasPostExtraMediaReference(
  tx: CirclesTransaction,
  media: string,
): Promise<boolean> {
  if (!(await postExtraMediaReady(tx))) return false;
  const rows = await tx
    .select({ postId: postExtraMedia.postId })
    .from(postExtraMedia)
    .where(eq(postExtraMedia.media, media))
    .limit(1);
  return rows.length > 0;
}

/**
 * The circles of live (not taken down) posts referencing this upload in postExtraMedia,
 * authorized identically to primary post media and video posters.
 */
export async function loadExtraMediaPostReferences(
  db: ExtraDatabase,
  mediaUrl: string,
): Promise<{ circleId: number | null }[]> {
  if (!(await postExtraMediaReady(db))) return [];
  return db
    .select({ circleId: posts.circleId })
    .from(postExtraMedia)
    .innerJoin(posts, eq(posts.id, postExtraMedia.postId))
    .where(
      and(
        eq(postExtraMedia.media, mediaUrl),
        notTakenDownSql("post", posts.id),
      ),
    );
}

export async function listExtraMediaKeysForPosts(
  db: ExtraDatabase,
  postIds: readonly number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>();
  if (!postIds.length || !(await postExtraMediaReady(db))) return map;
  const rows = await db
    .select({
      postId: postExtraMedia.postId,
      media: postExtraMedia.media,
      position: postExtraMedia.position,
    })
    .from(postExtraMedia)
    .where(
      and(
        sql`${postExtraMedia.postId} in (${sql.join(
          postIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      ),
    )
    .orderBy(asc(postExtraMedia.postId), asc(postExtraMedia.position));
  for (const row of rows) {
    const list = map.get(row.postId) ?? [];
    list.push(row.media);
    map.set(row.postId, list);
  }
  return map;
}
