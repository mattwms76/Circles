-- PREPARED ONLY. Not applied live. Needs explicit postgres owner approval.
-- Adds one covering btree index per foreign key that currently has none, so that deleting or
-- updating a referenced user, post, or prompt does not scan the referencing table.
--
-- Numbered 0060 because main already uses 0052 to 0059. The 30 Nov audit found 16 unindexed
-- foreign keys; 0055_circles_fk_covering_indexes.sql already covers 10 of them on the same
-- columns (under snake_case names), so this file adds only the 6 that 0055 does not:
-- circles."pinnedPostId", comments."authorId", "moderationCases"."subjectUserId",
-- reports."reporterId", "circlePrompts"."updatedBy" and "promptPosts"."circleId".
-- 0016 may already have built circles_pinned_post_same_circle_idx ("pinnedPostId", id) on live,
-- which covers that key. Skip any statement whose column already leads an index (see the
-- approval packet preflight).
--
-- CREATE INDEX CONCURRENTLY cannot run inside a transaction block, so this file has no BEGIN.
-- Run each statement on its own, in autocommit, in the same owner session that sets
-- circles.dbpolicy_approval. Every statement is IF NOT EXISTS, so a rerun is safe. If one fails
-- part way, check pg_index for an INVALID index with that name, drop it, and rerun.

SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';
SET lock_timeout = '5s';

DO $approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'FK covering indexes require explicit postgres owner approval';
  END IF;
END
$approval$;

CREATE INDEX CONCURRENTLY IF NOT EXISTS "circles_pinnedPostId_idx" ON circles_app.circles ("pinnedPostId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "comments_authorId_idx" ON circles_app.comments ("authorId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "moderationCases_subjectUserId_idx" ON circles_app."moderationCases" ("subjectUserId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "reports_reporterId_idx" ON circles_app.reports ("reporterId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "circlePrompts_updatedBy_idx" ON circles_publish."circlePrompts" ("updatedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "promptPosts_circleId_idx" ON circles_publish."promptPosts" ("circleId");
