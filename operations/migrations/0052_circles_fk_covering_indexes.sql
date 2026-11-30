-- PREPARED ONLY. Not applied live. Needs explicit postgres owner approval.
-- Adds one covering btree index per foreign key that currently has none, so that deleting or
-- updating a referenced user, post, or prompt does not scan the referencing table.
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

CREATE INDEX CONCURRENTLY IF NOT EXISTS "accountSuspensions_suspendedBy_idx" ON circles_app."accountSuspensions" ("suspendedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "circleBans_bannedBy_idx" ON circles_app."circleBans" ("bannedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "circleMemberAudit_actorId_idx" ON circles_app."circleMemberAudit" ("actorId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "circles_pinnedPostId_idx" ON circles_app.circles ("pinnedPostId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "comments_authorId_idx" ON circles_app.comments ("authorId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "contentTakedowns_takenDownBy_idx" ON circles_app."contentTakedowns" ("takenDownBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "moderationAppeals_authorId_idx" ON circles_app."moderationAppeals" ("authorId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "moderationAppeals_decidedById_idx" ON circles_app."moderationAppeals" ("decidedById");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "moderationCases_subjectUserId_idx" ON circles_app."moderationCases" ("subjectUserId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "reports_reporterId_idx" ON circles_app.reports ("reporterId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "safetyAdminActions_adminId_idx" ON circles_app."safetyAdminActions" ("adminId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "safetyReports_reviewedBy_idx" ON circles_app."safetyReports" ("reviewedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "safetyReports_subjectUserId_idx" ON circles_app."safetyReports" ("subjectUserId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "streams_hostId_idx" ON circles_app.streams ("hostId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "circlePrompts_updatedBy_idx" ON circles_publish."circlePrompts" ("updatedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "promptPosts_circleId_idx" ON circles_publish."promptPosts" ("circleId");
