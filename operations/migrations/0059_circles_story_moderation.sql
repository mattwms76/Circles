-- APPLIED live outside the tracked migration history: confirmed in the live catalog on
-- 3 Dec 2026. Do not run it again.
-- Stories as a moderation target.
-- Like 0028-0057 this needs explicit postgres owner approval and a backup first:
-- SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the same session.
-- Apply after 0058_circles_post_video_posters.sql.
--
-- Stories can be reported, and a moderator can take a story down. Both the report table and the
-- takedown table list their allowed target types in a check constraint, so both must accept
-- 'story' before the application can write one. A takedown stops the story's media from being
-- served, the same as a taken-down post or message.
--
-- Rollback (only while no 'story' rows exist):
--   ALTER TABLE circles_app."safetyReports" DROP CONSTRAINT safety_reports_target_type_check,
--     ADD CONSTRAINT safety_reports_target_type_check
--     CHECK ("targetType" IN ('post', 'comment', 'message', 'user', 'live_stream'));
--   ALTER TABLE circles_app."contentTakedowns" DROP CONSTRAINT content_takedowns_target_type_check,
--     ADD CONSTRAINT content_takedowns_target_type_check
--     CHECK ("targetType" IN ('post', 'comment', 'message', 'live_stream'));
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $story_moderation_guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Story moderation requires explicit postgres owner approval';
  END IF;
END
$story_moderation_guard$;

ALTER TABLE circles_app."safetyReports" DROP CONSTRAINT IF EXISTS safety_reports_target_type_check;
ALTER TABLE circles_app."safetyReports" ADD CONSTRAINT safety_reports_target_type_check
  CHECK ("targetType" IN ('post', 'comment', 'message', 'user', 'live_stream', 'story'));

ALTER TABLE circles_app."contentTakedowns" DROP CONSTRAINT IF EXISTS content_takedowns_target_type_check;
ALTER TABLE circles_app."contentTakedowns" ADD CONSTRAINT content_takedowns_target_type_check
  CHECK ("targetType" IN ('post', 'comment', 'message', 'live_stream', 'story'));

COMMIT;
