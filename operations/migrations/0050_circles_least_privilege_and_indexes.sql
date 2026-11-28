-- DB-18: least-privilege grants, forced RLS on operations health, and the
-- indexes the current query paths need.
--
-- Prepared only. Apply through the reviewed private PostgreSQL migration
-- workflow as postgres, after explicit owner approval.
--
-- Three independent, additive changes:
--
-- 1. The runtime role can no longer DELETE moderation cases or safety reports.
--    The application never deletes either table: cases are closed by updating
--    status, and reports are reviewed by updating them. Removing the privilege
--    means a compromised app session or a bug cannot erase the audit of what it
--    did. Content takedowns and account suspensions keep DELETE, because
--    restoring content and lifting a suspension really do remove those rows.
--
-- 2. circles_ops.health_runs gets FORCE ROW LEVEL SECURITY. It is the only
--    table in the schema that had RLS enabled but not forced, so its owner
--    bypassed the policy.
--
-- 3. Indexes for foreign keys with no leading index, the feed's actual keyset
--    order, and the ILIKE search paths. Without them, account deletion scans
--    each referencing table while holding locks, and every search is a
--    sequential scan.
--
-- Rollback: DROP the indexes created here, DROP the two deny triggers, and
-- GRANT DELETE back on the two tables. No rows are read or written.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

DO $approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
     OR pg_catalog.current_setting('circles.dbpolicy_approval', true)
        IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'DB-18 requires explicit postgres owner approval';
  END IF;
END
$approval$;

-- 1. Least privilege on the two append-mostly moderation tables.
REVOKE DELETE ON TABLE circles_app."moderationCases" FROM circles_app_runtime;
REVOKE DELETE ON TABLE circles_app."safetyReports" FROM circles_app_runtime;

-- Defence in depth: a grant restored by accident still cannot delete.
CREATE OR REPLACE FUNCTION circles_app.reject_moderation_history_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  RAISE EXCEPTION 'moderation history is append-only; close the record instead of deleting it';
END
$$;

REVOKE ALL ON FUNCTION circles_app.reject_moderation_history_delete()
  FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;

DROP TRIGGER IF EXISTS moderation_cases_no_delete ON circles_app."moderationCases";
CREATE TRIGGER moderation_cases_no_delete
  BEFORE DELETE ON circles_app."moderationCases"
  FOR EACH ROW EXECUTE FUNCTION circles_app.reject_moderation_history_delete();

DROP TRIGGER IF EXISTS safety_reports_no_delete ON circles_app."safetyReports";
CREATE TRIGGER safety_reports_no_delete
  BEFORE DELETE ON circles_app."safetyReports"
  FOR EACH ROW EXECUTE FUNCTION circles_app.reject_moderation_history_delete();

-- 2. The one table whose owner still bypassed its policy.
ALTER TABLE circles_ops.health_runs FORCE ROW LEVEL SECURITY;

-- 3a. Foreign keys with no leading index. Account deletion cascades through
-- several of these while holding row locks.
CREATE INDEX IF NOT EXISTS account_suspensions_suspended_by_fk_idx
  ON circles_app."accountSuspensions" ("suspendedBy");
CREATE INDEX IF NOT EXISTS active_host_leases_stream_fk_idx
  ON circles_app."activeHostLeases" ("streamId");
CREATE INDEX IF NOT EXISTS circle_bans_banned_by_fk_idx
  ON circles_app."circleBans" ("bannedBy");
CREATE INDEX IF NOT EXISTS circle_member_audit_actor_fk_idx
  ON circles_app."circleMemberAudit" ("actorId");
CREATE INDEX IF NOT EXISTS comments_author_fk_idx
  ON circles_app.comments ("authorId");
CREATE INDEX IF NOT EXISTS content_takedowns_taken_down_by_fk_idx
  ON circles_app."contentTakedowns" ("takenDownBy");
CREATE INDEX IF NOT EXISTS live_signals_stream_fk_idx
  ON circles_app."liveSignals" ("streamId");
CREATE INDEX IF NOT EXISTS moderation_appeals_author_fk_idx
  ON circles_app."moderationAppeals" ("authorId");
CREATE INDEX IF NOT EXISTS moderation_appeals_decided_by_fk_idx
  ON circles_app."moderationAppeals" ("decidedById");
CREATE INDEX IF NOT EXISTS moderation_cases_subject_user_fk_idx
  ON circles_app."moderationCases" ("subjectUserId");
CREATE INDEX IF NOT EXISTS reports_reporter_fk_idx
  ON circles_app.reports ("reporterId");
CREATE INDEX IF NOT EXISTS safety_admin_actions_admin_fk_idx
  ON circles_app."safetyAdminActions" ("adminId");
CREATE INDEX IF NOT EXISTS safety_reports_reviewed_by_fk_idx
  ON circles_app."safetyReports" ("reviewedBy");
CREATE INDEX IF NOT EXISTS safety_reports_subject_user_fk_idx
  ON circles_app."safetyReports" ("subjectUserId");
CREATE INDEX IF NOT EXISTS live_stream_circle_tombstone_fk_idx
  ON circles_app.streams ("circleId");
CREATE INDEX IF NOT EXISTS live_stream_host_history_fk_idx
  ON circles_app.streams ("hostId");
CREATE INDEX IF NOT EXISTS circle_prompts_updated_by_fk_idx
  ON circles_publish."circlePrompts" ("updatedBy");
CREATE INDEX IF NOT EXISTS prompt_posts_circle_fk_idx
  ON circles_publish."promptPosts" ("circleId");

-- 3b. The feed pages by ("createdAt" DESC, id DESC). Without id in the index,
-- posts sharing a timestamp are sorted at query time and the keyset can skip or
-- repeat rows. The old single-column indexes stay for other readers.
CREATE INDEX IF NOT EXISTS posts_created_at_id_idx
  ON circles_app.posts ("createdAt" DESC, id DESC);
CREATE INDEX IF NOT EXISTS posts_circle_created_at_id_idx
  ON circles_app.posts ("circleId", "createdAt" DESC, id DESC);

-- 3c. Search is ILIKE '%term%' over profile name/handle and post text, which
-- cannot use a btree index at all.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS profiles_name_trgm_idx
  ON circles_app.profiles USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS profiles_handle_trgm_idx
  ON circles_app.profiles USING gin (handle gin_trgm_ops);
CREATE INDEX IF NOT EXISTS posts_text_trgm_idx
  ON circles_app.posts USING gin (text gin_trgm_ops);

COMMIT;
