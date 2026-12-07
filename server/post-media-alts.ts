/**
 * Descriptions for post photos and videos (migration 0068). Entry points probe for the table first
 * and behave as if no post has a description until it exists, like video posters (0058).
 */
import { eq, sql } from "drizzle-orm";

import { postMediaAlts } from "../drizzle/post-media-alts-schema";
import type { CirclesDatabase, CirclesTransaction } from "./db";

type AltDatabase = CirclesDatabase | CirclesTransaction;

export const POST_MEDIA_ALT_MAX_LENGTH = 1000;

const MISSING_SCHEMA_RECHECK_MS = 60_000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

export function resetPostMediaAltSchemaProbe(): void {
  readyProbe = null;
}

export async function postMediaAltsReady(db: AltDatabase): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select pg_catalog.to_regclass('circles_app."postMediaAlts"') is not null as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

export async function loadPostMediaAlt(
  db: AltDatabase,
  postId: number,
): Promise<string | null> {
  if (!(await postMediaAltsReady(db))) return null;
  const rows = await db
    .select({ alt: postMediaAlts.alt })
    .from(postMediaAlts)
    .where(eq(postMediaAlts.postId, postId))
    .limit(1);
  return rows[0]?.alt ?? null;
}

/** Sets, replaces or (with an empty value) clears the description. False when 0068 is not applied. */
export async function savePostMediaAlt(
  tx: CirclesTransaction,
  postId: number,
  alt: string,
): Promise<boolean> {
  if (!(await postMediaAltsReady(tx))) return false;
  const next = alt.trim();
  if (!next) {
    await tx.delete(postMediaAlts).where(eq(postMediaAlts.postId, postId));
    return true;
  }
  await tx
    .insert(postMediaAlts)
    .values({ postId, alt: next })
    .onConflictDoUpdate({
      target: postMediaAlts.postId,
      set: { alt: next, updatedAt: new Date() },
    });
  return true;
}
