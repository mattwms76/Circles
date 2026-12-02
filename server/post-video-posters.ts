/**
 * Video post posters (prepared migration 0056). A poster is an ordinary managed image upload that
 * createPost links to one video post. It never gets its own access rule: GET /api/media/ authorizes
 * a poster through the same post, circle and takedown checks as the post's video.
 *
 * Code ships before the owner applies 0056, so every entry point first probes for the table and
 * behaves as if no post has a poster until it exists. The probe runs as its own statement, never
 * inside a failed query, so a missing table can't abort the caller's transaction.
 */
import { and, eq, sql } from "drizzle-orm";
import { posts, postVideoPosters } from "../drizzle/schema";
import { notTakenDownSql } from "./age-space";
import type { CirclesDatabase, CirclesTransaction } from "./db";

type PosterDatabase = CirclesDatabase | CirclesTransaction;

/** A missing table is re-checked after this long, so applying 0056 takes effect without a restart. */
const MISSING_SCHEMA_RECHECK_MS = 60_000;

let readyProbe: { ready: boolean; checkedAt: number } | null = null;

/** Test seam: forget the cached probe (for fixtures that create or drop the table). */
export function resetPostVideoPosterSchemaProbe(): void {
  readyProbe = null;
}

export async function postVideoPostersReady(
  db: PosterDatabase,
): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select pg_catalog.to_regclass('circles_app."postVideoPosters"') is not null as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

export async function loadPostVideoPoster(
  db: PosterDatabase,
  postId: number,
): Promise<string | null> {
  if (!(await postVideoPostersReady(db))) return null;
  const rows = await db
    .select({ poster: postVideoPosters.poster })
    .from(postVideoPosters)
    .where(eq(postVideoPosters.postId, postId))
    .limit(1);
  return rows[0]?.poster ?? null;
}

/** Caller holds the poster's socialUploads row lock and has validated ownership and type. */
export async function attachPostVideoPoster(
  tx: CirclesTransaction,
  postId: number,
  poster: string,
): Promise<boolean> {
  if (!(await postVideoPostersReady(tx))) return false;
  await tx.insert(postVideoPosters).values({ postId, poster });
  return true;
}

/** Any post (taken down or not) still showing this upload as its poster. */
export async function hasPostVideoPosterReference(
  tx: CirclesTransaction,
  media: string,
): Promise<boolean> {
  if (!(await postVideoPostersReady(tx))) return false;
  const rows = await tx
    .select({ postId: postVideoPosters.postId })
    .from(postVideoPosters)
    .where(eq(postVideoPosters.poster, media))
    .limit(1);
  return rows.length > 0;
}

/**
 * The circles of live (not taken down) posts using this upload as a poster, in the same shape
 * as the media proxy's direct post-reference read: a null circleId is a global post.
 */
export async function loadPosterPostReferences(
  db: PosterDatabase,
  mediaUrl: string,
): Promise<{ circleId: number | null }[]> {
  if (!(await postVideoPostersReady(db))) return [];
  return db
    .select({ circleId: posts.circleId })
    .from(postVideoPosters)
    .innerJoin(posts, eq(posts.id, postVideoPosters.postId))
    .where(
      and(
        eq(postVideoPosters.poster, mediaUrl),
        notTakenDownSql("post", posts.id),
      ),
    );
}
