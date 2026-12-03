-- APPLIED live on 3 Dec 2026 as migration version 20261203122307, with postgres owner approval.
-- Do not run it again. The guards below are kept as written when it was applied.
-- live_stream_host_history_fkey is NOT VALID by design (migration 0044). The constraint already
-- enforces every new or changed row. This validates the historical rows as well, but only when
-- none of them point at a missing user. If any do, the file refuses and changes nothing.
--
-- VALIDATE CONSTRAINT takes SHARE UPDATE EXCLUSIVE, so ordinary reads and writes continue.

SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';

DO $validate_host$
DECLARE
  orphan_count bigint;
  already_valid boolean;
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Stream host validation requires explicit postgres owner approval';
  END IF;

  SELECT convalidated INTO already_valid
  FROM pg_catalog.pg_constraint
  WHERE conrelid = 'circles_app.streams'::regclass
    AND conname = 'live_stream_host_history_fkey';
  IF already_valid IS NULL THEN
    RAISE EXCEPTION 'live_stream_host_history_fkey is missing; refusing to continue';
  END IF;
  IF already_valid THEN
    RAISE NOTICE 'live_stream_host_history_fkey is already validated; nothing to do';
    RETURN;
  END IF;

  SELECT count(*) INTO orphan_count
  FROM circles_app.streams AS stream
  WHERE stream."hostId" IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM circles_app.users AS account WHERE account.id = stream."hostId");
  IF orphan_count > 0 THEN
    RAISE EXCEPTION 'Refusing to validate: % stream rows reference a missing host', orphan_count;
  END IF;

  ALTER TABLE circles_app.streams VALIDATE CONSTRAINT live_stream_host_history_fkey;
END
$validate_host$;

COMMIT;
