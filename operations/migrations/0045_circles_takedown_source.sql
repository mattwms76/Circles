-- APPLIED live on 1 Dec 2026 as migration version 20261201051736. Do not run it again.
-- Who removed a piece of content.
-- Like 0028-0044 this needs explicit postgres owner approval and a backup first:
-- SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the same session.
-- Apply after 0039_circles_platform_safety.sql.
--
-- circles_app."contentTakedowns".source records who removed the content: 'admin',
-- 'circle_moderation', 'moderator_removed' or 'author_deleted'. An admin takedown on content a
-- circle moderator already removed now takes over the record instead of being ignored, an
-- overturned circle appeal only lifts circle removals, and an admin restore never brings back
-- something its author deleted. Existing rows are backfilled from their reason.
--
-- Rollback:
--   ALTER TABLE circles_app."contentTakedowns" DROP COLUMN source;
--   REVOKE UPDATE ON TABLE circles_app."contentTakedowns" FROM circles_app_runtime;
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $takedown_source_guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Takedown source requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app."contentTakedowns"') IS NULL THEN
    RAISE EXCEPTION '0039_circles_platform_safety must be applied before 0045';
  END IF;
END
$takedown_source_guard$;

-- Who removed the content.
ALTER TABLE circles_app."contentTakedowns"
  ADD COLUMN IF NOT EXISTS source varchar(32) NOT NULL DEFAULT 'admin';
UPDATE circles_app."contentTakedowns"
  SET source = reason
  WHERE reason IN ('circle_moderation', 'moderator_removed', 'author_deleted')
    AND source = 'admin';
ALTER TABLE circles_app."contentTakedowns" DROP CONSTRAINT IF EXISTS content_takedowns_source_check;
ALTER TABLE circles_app."contentTakedowns"
  ADD CONSTRAINT content_takedowns_source_check
  CHECK (source IN ('admin', 'circle_moderation', 'moderator_removed', 'author_deleted'));
-- An admin takedown upserts over a circle removal, which needs UPDATE.
GRANT UPDATE ON TABLE circles_app."contentTakedowns" TO circles_app_runtime;
COMMIT;
