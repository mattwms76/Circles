-- APPLIED live on 7 Dec 2026 with postgres owner approval. Do not run it again.
-- Owners and moderators are told when someone asks to join (membership_requested).
-- Until this replaces the activity kind check, that insert fails and the join rolls back.
-- Existing rows already satisfy the wider list, so the constraint is validated immediately.
-- Rollback: restore the previous kind list after deleting membership_requested rows.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $membership_requests$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Membership request activity requires explicit postgres owner approval';
  END IF;
END
$membership_requests$;

ALTER TABLE circles_app."activityItems"
  DROP CONSTRAINT IF EXISTS activity_items_kind_check;
ALTER TABLE circles_app."activityItems"
  ADD CONSTRAINT activity_items_kind_check
  CHECK (kind IN (
    'comment_on_your_post',
    'membership_requested',
    'membership_approved',
    'moderation_post_removed',
    'moderation_appeal_received',
    'moderation_appeal_decided'
  ));

ALTER TABLE circles_app."activityItems"
  DROP CONSTRAINT IF EXISTS activity_items_target_shape_check;
ALTER TABLE circles_app."activityItems"
  ADD CONSTRAINT activity_items_target_shape_check
  CHECK (
    kind NOT IN ('membership_approved', 'membership_requested')
    OR "postId" IS NULL
  );
COMMIT;
