-- PREPARED ONLY. No production execution or provider delivery result is implied.
-- Append after 0065. The operator sets approval in the same owner session.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $owner$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Push locale migration requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app."circleInvites"') IS NULL THEN
    RAISE EXCEPTION 'Install the accepted 0065 predecessor first';
  END IF;
END
$owner$;
-- Existing devices keep generic English until they explicitly register a locale.
-- No existing ACL, RLS policy, sequence, row ID, installation proof or schedule changes.
ALTER TABLE circles_app."devicePushTokens" ADD COLUMN locale varchar(2) NOT NULL DEFAULT 'en';
ALTER TABLE circles_app."devicePushTokens" ADD CONSTRAINT "devicePushTokens_locale_check" CHECK (locale IN ('en','es'));
COMMIT;
