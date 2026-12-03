-- APPLIED live on 1 Dec 2026 as migration version 20261201051721. Do not run it again.
-- Code-smell remediation, Phase 1 finding 1: one push-token table.
-- Like 0028-0040, application requires explicit postgres owner
-- approval: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the same session.
-- Apply after 0036_device_push_tokens.sql.
--
-- Background: the app had two parallel push stacks. The phone registered with both, but only
-- circles_app."devicePushTokens" (0036) was ever read when sending. The older table,
-- circles_publish."devicePushTokens" (0017), only filled up. The server now uses a single stack
-- (server/push-notifications.ts, circles_app."devicePushTokens").
--
-- What it does
--   1. Copies any rows from circles_publish."devicePushTokens" into circles_app."devicePushTokens"
--      (a token already present is left exactly as it is; nothing is overwritten).
--   2. Adds format checks for newly written rows (NOT VALID: existing rows are not re-checked).
--   3. Leaves circles_publish."devicePushTokens" in place and untouched. Nothing is dropped; once you
--      are satisfied nothing else reads it you may drop it yourself.
--
-- Rollback: nothing to undo in the old table. To remove the copied rows:
--   DELETE FROM circles_app."devicePushTokens" t USING circles_publish."devicePushTokens" o
--     WHERE t."expoPushToken" = o.token AND t."userId" = o."userId";
--   ALTER TABLE circles_app."devicePushTokens" DROP CONSTRAINT IF EXISTS device_push_tokens_token_format,
--     DROP CONSTRAINT IF EXISTS device_push_tokens_platform_check;
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $push_unification_guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Push token unification requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app."devicePushTokens"') IS NULL THEN
    RAISE EXCEPTION '0036_device_push_tokens must be applied before 0041_circles_push_token_unification';
  END IF;
END
$push_unification_guard$;

DO $copy_legacy_tokens$
BEGIN
  IF pg_catalog.to_regclass('circles_publish."devicePushTokens"') IS NULL THEN
    RAISE NOTICE 'circles_publish."devicePushTokens" not present; nothing to copy';
    RETURN;
  END IF;
  EXECUTE $copy$
    INSERT INTO circles_app."devicePushTokens" ("userId", "expoPushToken", "platform", "createdAt", "updatedAt")
    SELECT DISTINCT ON (o.token) o."userId", o.token, o.platform, o."updatedAt", o."updatedAt"
    FROM circles_publish."devicePushTokens" o
    JOIN circles_app.users u ON u.id = o."userId"
    WHERE o.token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,160}\]$'
    ORDER BY o.token, o."updatedAt" DESC
    ON CONFLICT ("expoPushToken") DO NOTHING
  $copy$;
END
$copy_legacy_tokens$;

ALTER TABLE circles_app."devicePushTokens"
  DROP CONSTRAINT IF EXISTS device_push_tokens_token_format;
ALTER TABLE circles_app."devicePushTokens"
  ADD CONSTRAINT device_push_tokens_token_format
  CHECK ("expoPushToken" ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,160}\]$') NOT VALID;
ALTER TABLE circles_app."devicePushTokens"
  DROP CONSTRAINT IF EXISTS device_push_tokens_platform_check;
ALTER TABLE circles_app."devicePushTokens"
  ADD CONSTRAINT device_push_tokens_platform_check
  CHECK ("platform" IN ('ios', 'android')) NOT VALID;
COMMIT;
