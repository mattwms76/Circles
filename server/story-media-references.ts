import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { stories } from "../drizzle/stories-schema";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { notTakenDownSql } from "./age-space";
import { isStoriesReady } from "./stories-readiness";

type Database = CirclesDatabase | CirclesTransaction;
async function optionalStoriesReady(db: Database): Promise<boolean> {
  if (await isStoriesReady(db)) return true;
  const evidence = await db.execute<{ present: boolean }>(sql`SELECT EXISTS (
    SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'circles_stories'
  ) AS present LIMIT 1`);
  // Only genuinely absent optional schema can be ignored. Drift must not erase reference
  // evidence and thereby make a retained Story object eligible for physical reclamation.
  if (evidence.rows[0]?.present !== false)
    throw new Error("Stories reference contract is unavailable");
  return false;
}
/** Exact story references only: global still requires a signed-in viewer. */
export async function loadActiveStoryMediaReferences(
  db: Database,
  media: string,
): Promise<{ global: boolean; circleIds: number[] }> {
  if (!(await optionalStoriesReady(db)))
    return { global: false, circleIds: [] };
  const rows = await db
    .select({ circleId: stories.circleId })
    .from(stories)
    .where(
      and(
        eq(stories.media, media),
        isNull(stories.deletedAt),
        gt(stories.expiresAt, sql`pg_catalog.clock_timestamp()`),
        // A taken-down story stops authorising its media, like a taken-down post or message.
        notTakenDownSql("story", stories.id),
      ),
    )
    .limit(200);
  return {
    global: rows.some((row) => row.circleId === null),
    circleIds: [
      ...new Set(
        rows.flatMap((row) => (row.circleId === null ? [] : [row.circleId])),
      ),
    ].sort((a, b) => a - b),
  };
}
/** Expiry/deletion hides a story but does not authorize physical object erasure. */
export async function hasStoryMediaAttachment(
  db: Database,
  media: string,
): Promise<boolean> {
  // Serving readiness/visibility is not retention authority. Even a hidden, expired or
  // author-deleted Story references its object until the owner purge removes the row.
  const contract = await db.execute<{ absent: boolean; readable: boolean }>(sql`
    select
      not exists (select 1 from pg_catalog.pg_namespace where nspname = 'circles_stories') as absent,
      exists (
        select 1 from pg_catalog.pg_attribute a
        where a.attrelid = pg_catalog.to_regclass('circles_stories.stories')
          and a.attname = 'media' and not a.attisdropped
          and pg_catalog.format_type(a.atttypid, a.atttypmod) = 'character varying(2048)'
          and pg_catalog.has_column_privilege(current_user, a.attrelid, a.attnum, 'SELECT')
      ) as readable limit 1
  `);
  if (contract.rows[0]?.absent === true) return false;
  if (contract.rows[0]?.readable !== true)
    throw new Error("Stories physical reference contract is unavailable");
  const rows = await db
    .select({ id: stories.id })
    .from(stories)
    .where(eq(stories.media, media))
    .limit(1);
  return rows.length > 0;
}
