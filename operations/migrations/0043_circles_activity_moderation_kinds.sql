-- APPLIED live on 3 Dec 2026 as migration version 20261203080606. Do not run it again.
-- Activity kinds for moderation notices.
-- The application writes `moderation_post_removed`, `moderation_appeal_received` and
-- `moderation_appeal_decided` activity rows (shared/activity.ts ACTIVITY_KINDS), but the original
-- 0010 CHECK only allowed `comment_on_your_post` and `membership_approved`. Until this is applied,
-- every moderator post removal and every appeal fails inside its transaction (HTTP 500) and is
-- rolled back. Like 0028-0042 this needs explicit postgres owner approval and a backup first.
-- Existing rows already satisfy the wider list, so the constraint is validated immediately.
-- Rollback: re-add the two-kind constraint after deleting any moderation_* activity rows.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $activity_moderation_kinds$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Activity moderation kinds require explicit postgres owner approval';
  END IF;
END
$activity_moderation_kinds$;

ALTER TABLE circles_app."activityItems"
  DROP CONSTRAINT IF EXISTS activity_items_kind_check;
ALTER TABLE circles_app."activityItems"
  ADD CONSTRAINT activity_items_kind_check
  CHECK (kind IN (
    'comment_on_your_post',
    'membership_approved',
    'moderation_post_removed',
    'moderation_appeal_received',
    'moderation_appeal_decided'
  ));
COMMIT;
