-- Removed content is held for 90 days, then permanently deleted.
-- APPLIED live on 7 Dec 2026 with postgres owner approval. Do not run it again.
-- Like 0028-0059 this needs explicit postgres owner approval and a backup first:
-- SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the same session.
-- Apply after 0059_circles_story_moderation.sql.
--
-- circles_app."contentTakedowns" gains:
--   "purgeAfter" timestamptz NOT NULL  -- removal time + 90 days (REMOVED_CONTENT_HOLD_DAYS).
--                                         Existing rows are backfilled from "createdAt".
--   "purgedAt"   timestamptz NULL      -- set when the content was permanently deleted. The
--                                         takedown row stays as a tombstone.
-- While "purgedAt" IS NULL the content is held: hidden from everyone, appealable until
-- "purgeAfter", restorable. Once due (and no appeal is pending) the server's maintenance job deletes
-- a removed post and queues its media; held stories are deleted by purge_expired_stories() below.
--
-- safetyAdminActions.action gains 'purge' (written with "adminId" NULL: the system).
--
-- Stories: purge_expired_stories() (0040, pg_cron) used to delete every story 7 days after it
-- expired, which would delete a taken-down story long before its 90-day hold ends. It is replaced
-- so a held story is kept (and its media stays referenced) until "purgeAfter"; when it is then
-- deleted, its takedown is marked purged and an audit row is written. Stories keep their strict
-- no-DELETE runtime contract: only this owner function deletes them.
--
-- Rollback (the held-story rule is lost; purged content cannot be brought back):
--   Re-run section 2 of 0040_circles_account_deletion.sql to restore the previous
--   circles_stories.purge_expired_stories(interval).
--   ALTER TABLE circles_app."safetyAdminActions" DROP CONSTRAINT safety_admin_actions_action_check,
--     ADD CONSTRAINT safety_admin_actions_action_check
--     CHECK (action IN ('dismiss', 'takedown', 'restore', 'suspend', 'unsuspend'));
--     (only while no 'purge' rows exist)
--   DROP INDEX IF EXISTS circles_app.content_takedowns_purge_due_idx;
--   ALTER TABLE circles_app."contentTakedowns" DROP COLUMN "purgedAt", DROP COLUMN "purgeAfter";
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $removed_content_hold_guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Removed content hold requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app."contentTakedowns"') IS NULL THEN
    RAISE EXCEPTION '0039_circles_platform_safety must be applied before 0060';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'circles_app."contentTakedowns"'::pg_catalog.regclass
      AND attname = 'source' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION '0045_circles_takedown_source must be applied before 0060';
  END IF;
  IF pg_catalog.to_regclass('circles_app."mediaDeletionJobs"') IS NULL THEN
    RAISE EXCEPTION '0034_media_deletion_jobs must be applied before 0060';
  END IF;
END
$removed_content_hold_guard$;

-- 1. The hold clock. Added nullable, backfilled, then made NOT NULL with the default.
ALTER TABLE circles_app."contentTakedowns"
  ADD COLUMN IF NOT EXISTS "purgeAfter" timestamptz;
ALTER TABLE circles_app."contentTakedowns"
  ADD COLUMN IF NOT EXISTS "purgedAt" timestamptz;
UPDATE circles_app."contentTakedowns"
  SET "purgeAfter" = "createdAt" + interval '90 days'
  WHERE "purgeAfter" IS NULL;
ALTER TABLE circles_app."contentTakedowns"
  ALTER COLUMN "purgeAfter" SET DEFAULT (pg_catalog.now() + interval '90 days');
ALTER TABLE circles_app."contentTakedowns"
  ALTER COLUMN "purgeAfter" SET NOT NULL;
ALTER TABLE circles_app."contentTakedowns" DROP CONSTRAINT IF EXISTS content_takedowns_purged_after_created_check;
ALTER TABLE circles_app."contentTakedowns"
  ADD CONSTRAINT content_takedowns_purged_after_created_check
  CHECK ("purgedAt" IS NULL OR "purgedAt" >= "createdAt");

-- Due lookup: held rows ordered by their deadline.
CREATE INDEX IF NOT EXISTS content_takedowns_purge_due_idx
  ON circles_app."contentTakedowns" ("purgeAfter")
  WHERE "purgedAt" IS NULL;

-- 2. System purge audit rows.
ALTER TABLE circles_app."safetyAdminActions" DROP CONSTRAINT IF EXISTS safety_admin_actions_action_check;
ALTER TABLE circles_app."safetyAdminActions" ADD CONSTRAINT safety_admin_actions_action_check
  CHECK (action IN ('dismiss', 'takedown', 'restore', 'suspend', 'unsuspend', 'purge'));

-- 3. Runtime grants. The purge job sets "purgedAt" (UPDATE was granted in 0045) and deletes the
-- post row (DELETE on posts is already granted for author deletion). Re-stated so the contract is
-- explicit in one place.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."contentTakedowns" TO circles_app_runtime;

-- 4. Stories: keep held stories until their hold ends.
DO $stories_hold_purge$
BEGIN
  IF pg_catalog.to_regclass('circles_stories.stories') IS NULL THEN
    RAISE NOTICE 'circles_stories.stories not installed (0033); skipping the story purge function';
    RETURN;
  END IF;
  EXECUTE $fn$
    CREATE OR REPLACE FUNCTION circles_stories.purge_expired_stories(retention interval DEFAULT interval '7 days')
    RETURNS integer
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog
    AS $body$
    DECLARE
      purged integer;
      posters_in_use text[] := ARRAY[]::text[];
      cutoff timestamptz := pg_catalog.statement_timestamp() - retention;
      held_ids integer[];
    BEGIN
      IF retention < interval '1 day' THEN
        RAISE EXCEPTION 'Story retention must be at least one day';
      END IF;
      IF pg_catalog.to_regclass('circles_app."postVideoPosters"') IS NOT NULL THEN
        EXECUTE 'SELECT COALESCE(pg_catalog.array_agg(DISTINCT poster), ARRAY[]::text[]) FROM circles_app."postVideoPosters"'
          INTO posters_in_use;
      END IF;
      -- A taken-down story is held until its "purgeAfter"; it is not purged (and keeps its media
      -- referenced) before then, however long ago it expired.
      SELECT COALESCE(pg_catalog.array_agg(t."targetId"), ARRAY[]::integer[]) INTO held_ids
      FROM circles_app."contentTakedowns" t
      WHERE t."targetType" = 'story'
        AND t."purgedAt" IS NULL
        AND t."purgeAfter" > pg_catalog.statement_timestamp();
      -- Queue the stored media for physical deletion unless something still uses it: a post, a
      -- video poster, a message, a story that is not being purged, a profile avatar or cover, a
      -- circle image or a stream thumbnail. The upload row is kept under the same rule.
      INSERT INTO circles_app."mediaDeletionJobs" ("storageKey", "reason")
      SELECT DISTINCT su."storageKey", 'story_expired'
      FROM circles_stories.stories s
      JOIN circles_app."socialUploads" su ON su.url = s.media
      WHERE s."expiresAt" < cutoff
        AND NOT (s.id = ANY(held_ids))
        AND s.media IS NOT NULL
        AND NOT (s.media = ANY(posters_in_use))
        AND NOT EXISTS (SELECT 1 FROM circles_app.posts p WHERE p.media = s.media)
        AND NOT EXISTS (SELECT 1 FROM circles_app.messages m WHERE m.media = s.media)
        AND NOT EXISTS (SELECT 1 FROM circles_stories.stories o WHERE o.media = s.media
          AND (o."expiresAt" >= cutoff OR o.id = ANY(held_ids)))
        AND NOT EXISTS (SELECT 1 FROM circles_app.profiles pr WHERE pr.avatar = s.media OR pr.cover = s.media)
        AND NOT EXISTS (SELECT 1 FROM circles_app.circles c WHERE c.image = s.media)
        AND NOT EXISTS (SELECT 1 FROM circles_app.streams st WHERE st.thumbnail = s.media)
      ON CONFLICT ("storageKey") DO NOTHING;
      WITH gone AS (
        DELETE FROM circles_stories.stories s
        WHERE s."expiresAt" < cutoff
          AND NOT (s.id = ANY(held_ids))
        RETURNING s.id, s.media
      ), freed AS (
        DELETE FROM circles_app."socialUploads" su
        WHERE su.url IN (SELECT media FROM gone WHERE media IS NOT NULL)
          AND NOT (su.url = ANY(posters_in_use))
          AND NOT EXISTS (SELECT 1 FROM circles_app.posts p WHERE p.media = su.url)
          AND NOT EXISTS (SELECT 1 FROM circles_app.messages m WHERE m.media = su.url)
          AND NOT EXISTS (SELECT 1 FROM circles_stories.stories o WHERE o.media = su.url
            AND (o."expiresAt" >= cutoff OR o.id = ANY(held_ids)))
          AND NOT EXISTS (SELECT 1 FROM circles_app.profiles pr WHERE pr.avatar = su.url OR pr.cover = su.url)
          AND NOT EXISTS (SELECT 1 FROM circles_app.circles c WHERE c.image = su.url)
          AND NOT EXISTS (SELECT 1 FROM circles_app.streams st WHERE st.thumbnail = su.url)
        RETURNING 1
      ), tombstoned AS (
        -- The takedown of a purged story stays as a tombstone, marked purged.
        UPDATE circles_app."contentTakedowns" t
        SET "purgedAt" = pg_catalog.statement_timestamp()
        FROM gone
        WHERE t."targetType" = 'story'
          AND t."targetId" = gone.id
          AND t."purgedAt" IS NULL
        RETURNING t."targetId"
      ), audited AS (
        INSERT INTO circles_app."safetyAdminActions" ("adminId", action, "targetType", "targetId", note)
        SELECT NULL, 'purge', 'story', tombstoned."targetId", 'retention_expired'
        FROM tombstoned
        RETURNING 1
      )
      SELECT pg_catalog.count(*)::integer INTO purged FROM gone;
      RETURN purged;
    END
    $body$
  $fn$;
  REVOKE ALL ON FUNCTION circles_stories.purge_expired_stories(interval) FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;
END
$stories_hold_purge$;
COMMIT;
