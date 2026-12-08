-- Message-request activity kinds. PREPARED ONLY — not applied live.
-- The app writes `message_request` (recipient) and `message_request_accepted` (sender)
-- activity rows so tapping an Updates item opens the requester or the new conversation.
-- Until this replaces the activity kind check, those inserts fail and are rolled back.
-- Requires postgres owner approval: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'.
-- Existing rows already satisfy the wider list, so the constraint is validated immediately.
-- Rollback: restore the previous kind list after deleting message_request* activity rows.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $message_request_activity$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Message request activity kinds require explicit postgres owner approval';
  END IF;
END
$message_request_activity$;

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
    'moderation_appeal_decided',
    'message_request',
    'message_request_accepted'
  ));

ALTER TABLE circles_app."activityItems"
  DROP CONSTRAINT IF EXISTS activity_items_target_shape_check;
ALTER TABLE circles_app."activityItems"
  ADD CONSTRAINT activity_items_target_shape_check
  CHECK (
    kind NOT IN (
      'membership_approved',
      'membership_requested',
      'message_request',
      'message_request_accepted'
    )
    OR "postId" IS NULL
  );
COMMIT;
