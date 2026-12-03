-- APPLIED live on 2 Dec 2026 as migration version 20261202102020. Do not run it again.
-- Covering indexes for the 18 circles_app foreign keys that had none.
-- Like 0028-0054, application requires explicit postgres
-- owner approval (SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session).
--
-- Supabase's performance advisor (unindexed_foreign_keys) flagged these. Without an index,
-- deleting or updating a referenced user, circle or stream scans the whole referencing table,
-- and joins on these columns can't use an index. Every index is a plain b-tree on the single FK
-- column; nothing else changes.
--
-- The tables were small when this was written (Dec 2026), so a normal CREATE INDEX inside one
-- short transaction holds its write lock only briefly; lock_timeout makes it give up rather than
-- queue behind live traffic. On a large table, run each statement as CREATE INDEX CONCURRENTLY
-- outside a transaction instead.
--
-- Rollback: DROP INDEX circles_app.<name> for each index below. No data depends on them.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $fk_covering_indexes$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Foreign-key covering indexes require explicit postgres owner approval';
  END IF;
END
$fk_covering_indexes$;

CREATE INDEX IF NOT EXISTS "account_suspensions_suspended_by_idx"
  ON circles_app."accountSuspensions" ("suspendedBy");
CREATE INDEX IF NOT EXISTS "active_host_leases_stream_id_idx"
  ON circles_app."activeHostLeases" ("streamId");
CREATE INDEX IF NOT EXISTS "circle_bans_banned_by_idx"
  ON circles_app."circleBans" ("bannedBy");
CREATE INDEX IF NOT EXISTS "circle_member_audit_actor_id_idx"
  ON circles_app."circleMemberAudit" ("actorId");
CREATE INDEX IF NOT EXISTS "content_takedowns_taken_down_by_idx"
  ON circles_app."contentTakedowns" ("takenDownBy");
CREATE INDEX IF NOT EXISTS "live_signals_stream_id_idx"
  ON circles_app."liveSignals" ("streamId");
CREATE INDEX IF NOT EXISTS "live_viewer_mutes_muted_by_idx"
  ON circles_app."liveViewerMutes" ("mutedBy");
CREATE INDEX IF NOT EXISTS "moderation_appeals_author_id_idx"
  ON circles_app."moderationAppeals" ("authorId");
CREATE INDEX IF NOT EXISTS "moderation_appeals_decided_by_id_idx"
  ON circles_app."moderationAppeals" ("decidedById");
CREATE INDEX IF NOT EXISTS "safety_admin_actions_admin_id_idx"
  ON circles_app."safetyAdminActions" ("adminId");
CREATE INDEX IF NOT EXISTS "safety_reports_reviewed_by_idx"
  ON circles_app."safetyReports" ("reviewedBy");
CREATE INDEX IF NOT EXISTS "safety_reports_subject_user_id_idx"
  ON circles_app."safetyReports" ("subjectUserId");
CREATE INDEX IF NOT EXISTS "scheduled_streams_circle_id_idx"
  ON circles_app."scheduledStreams" ("circleId");
CREATE INDEX IF NOT EXISTS "scheduled_streams_started_stream_id_idx"
  ON circles_app."scheduledStreams" ("startedStreamId");
CREATE INDEX IF NOT EXISTS "streams_circle_id_idx"
  ON circles_app."streams" ("circleId");
CREATE INDEX IF NOT EXISTS "streams_host_id_idx"
  ON circles_app."streams" ("hostId");
CREATE INDEX IF NOT EXISTS "teen_graduation_choices_circle_id_idx"
  ON circles_app."teenGraduationChoices" ("circleId");
CREATE INDEX IF NOT EXISTS "teen_graduation_choices_moved_circle_id_idx"
  ON circles_app."teenGraduationChoices" ("movedCircleId");

COMMIT;
