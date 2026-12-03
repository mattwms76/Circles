-- APPLIED live on 1 Dec 2026 as migration version 20261201051720. Do not run it again.
-- Phase 1 safety, outcome 5: self-service account deletion and data export (UK GDPR).
-- Like 0028-0036, application requires explicit postgres owner
-- approval: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the same session.
-- Apply after 0039_circles_platform_safety.sql (and 0033_circles_stories.sql, 0034_media_deletion_jobs.sql).
--
-- What it does
--   1. circles_app."safetyReports"."reporterId" becomes nullable with ON DELETE SET NULL, so a
--      report someone filed survives (anonymised) when they delete their account. Without this the
--      report would be deleted with them, and a child-safety report must not vanish that way.
--   2. circles_stories.purge_expired_stories(): physically removes stories (and their views) once
--      they have been expired for 7 days, and queues their stored media for deletion. Until now
--      stories only stopped being *visible* after 24 hours; the rows and media were kept forever.
--   3. Schedules that purge daily through pg_cron when pg_cron is installed (it is on Supabase).
--      If pg_cron is missing the migration still succeeds and prints a NOTICE: run the function
--      from any scheduler instead.
--
-- Account deletion itself is application code (server/account-service.ts). Full deletion needs no
-- further grants because the cascading deletes run inside PostgreSQL; the under-16 shell scrub
-- deletes row by row and uses an owner function for stories, story views and receipts (step 4).
--
-- Rollback:
--   SELECT cron.unschedule('circles-stories-purge-v1');   -- if scheduled
--   DROP FUNCTION IF EXISTS circles_stories.purge_expired_stories(interval);
--   DROP FUNCTION IF EXISTS circles_app.erase_refused_account_rows(integer);
--   (the reporterId change is safe to leave in place)
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $account_deletion_guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Account deletion requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app."safetyReports"') IS NULL THEN
    RAISE EXCEPTION '0039_circles_platform_safety must be applied before 0040_circles_account_deletion';
  END IF;
END
$account_deletion_guard$;

-- 1. Keep reports a person filed after that person's account is gone.
ALTER TABLE circles_app."safetyReports" ALTER COLUMN "reporterId" DROP NOT NULL;
ALTER TABLE circles_app."safetyReports" DROP CONSTRAINT IF EXISTS "safetyReports_reporterId_fkey";
ALTER TABLE circles_app."safetyReports"
  ADD CONSTRAINT "safetyReports_reporterId_fkey"
  FOREIGN KEY ("reporterId") REFERENCES circles_app.users(id) ON DELETE SET NULL;

-- 2. Story purge (stories are only *visible* for 24 hours; this removes the data).
DO $stories_purge$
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
    BEGIN
      IF retention < interval '1 day' THEN
        RAISE EXCEPTION 'Story retention must be at least one day';
      END IF;
      IF pg_catalog.to_regclass('circles_app."postVideoPosters"') IS NOT NULL THEN
        EXECUTE 'SELECT COALESCE(pg_catalog.array_agg(DISTINCT poster), ARRAY[]::text[]) FROM circles_app."postVideoPosters"'
          INTO posters_in_use;
      END IF;
      -- Queue the stored media for physical deletion unless something still uses it: a post, a
      -- video poster, a message, a story that is not being purged, a profile avatar or cover, a
      -- circle image or a stream thumbnail. The upload row is kept under the same rule.
      INSERT INTO circles_app."mediaDeletionJobs" ("storageKey", "reason")
      SELECT DISTINCT su."storageKey", 'story_expired'
      FROM circles_stories.stories s
      JOIN circles_app."socialUploads" su ON su.url = s.media
      WHERE s."expiresAt" < pg_catalog.statement_timestamp() - retention
        AND s.media IS NOT NULL
        AND NOT (s.media = ANY(posters_in_use))
        AND NOT EXISTS (SELECT 1 FROM circles_app.posts p WHERE p.media = s.media)
        AND NOT EXISTS (SELECT 1 FROM circles_app.messages m WHERE m.media = s.media)
        AND NOT EXISTS (SELECT 1 FROM circles_stories.stories o WHERE o.media = s.media
          AND o."expiresAt" >= pg_catalog.statement_timestamp() - retention)
        AND NOT EXISTS (SELECT 1 FROM circles_app.profiles pr WHERE pr.avatar = s.media OR pr.cover = s.media)
        AND NOT EXISTS (SELECT 1 FROM circles_app.circles c WHERE c.image = s.media)
        AND NOT EXISTS (SELECT 1 FROM circles_app.streams st WHERE st.thumbnail = s.media)
      ON CONFLICT ("storageKey") DO NOTHING;
      WITH gone AS (
        DELETE FROM circles_stories.stories s
        WHERE s."expiresAt" < pg_catalog.statement_timestamp() - retention
        RETURNING s.media
      ), freed AS (
        DELETE FROM circles_app."socialUploads" su
        WHERE su.url IN (SELECT media FROM gone WHERE media IS NOT NULL)
          AND NOT (su.url = ANY(posters_in_use))
          AND NOT EXISTS (SELECT 1 FROM circles_app.posts p WHERE p.media = su.url)
          AND NOT EXISTS (SELECT 1 FROM circles_app.messages m WHERE m.media = su.url)
          AND NOT EXISTS (SELECT 1 FROM circles_stories.stories o WHERE o.media = su.url
            AND o."expiresAt" >= pg_catalog.statement_timestamp() - retention)
          AND NOT EXISTS (SELECT 1 FROM circles_app.profiles pr WHERE pr.avatar = su.url OR pr.cover = su.url)
          AND NOT EXISTS (SELECT 1 FROM circles_app.circles c WHERE c.image = su.url)
          AND NOT EXISTS (SELECT 1 FROM circles_app.streams st WHERE st.thumbnail = su.url)
        RETURNING 1
      )
      SELECT pg_catalog.count(*)::integer INTO purged FROM gone;
      RETURN purged;
    END
    $body$
  $fn$;
  REVOKE ALL ON FUNCTION circles_stories.purge_expired_stories(interval) FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;
END
$stories_purge$;

-- 3. Daily schedule (03:25 UTC), only when pg_cron exists. Re-running updates the same job.
DO $stories_cron$
BEGIN
  IF pg_catalog.to_regprocedure('circles_stories.purge_expired_stories(interval)') IS NULL THEN
    RETURN;
  END IF;
  IF pg_catalog.to_regnamespace('cron') IS NULL THEN
    RAISE NOTICE 'pg_cron is not installed: schedule SELECT circles_stories.purge_expired_stories() daily from another scheduler';
    RETURN;
  END IF;
  PERFORM cron.schedule('circles-stories-purge-v1', '25 3 * * *', 'SELECT circles_stories.purge_expired_stories()');
END
$stories_cron$;

-- 4. A refused under-16 keeps a bare user row, so their rows are erased table by table by the app
--    (server/account-service.ts scrubShellAccount) rather than by the user-row cascade. Stories,
--    story views and publish receipts keep their strict no-DELETE runtime contracts, so this owner
--    function erases those for a refused account only.
CREATE OR REPLACE FUNCTION circles_app.erase_refused_account_rows(target_user integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $erase_refused$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM circles_app."userAgeRecords" r
    WHERE r."userId" = target_user AND r.status = 'refused_under_minimum'
  ) THEN
    RAISE EXCEPTION 'Only a refused under-16 account is scrubbed this way'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF pg_catalog.to_regclass('circles_stories.story_views') IS NOT NULL THEN
    EXECUTE 'DELETE FROM circles_stories.story_views WHERE "viewerId" = $1' USING target_user;
  END IF;
  IF pg_catalog.to_regclass('circles_stories.stories') IS NOT NULL THEN
    EXECUTE 'DELETE FROM circles_stories.stories WHERE "authorId" = $1' USING target_user;
  END IF;
  IF pg_catalog.to_regclass('circles_publish."postPublishReceipts"') IS NOT NULL THEN
    EXECUTE 'DELETE FROM circles_publish."postPublishReceipts" WHERE "actorId" = $1' USING target_user;
  END IF;
END;
$erase_refused$;
ALTER FUNCTION circles_app.erase_refused_account_rows(integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_app.erase_refused_account_rows(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION circles_app.erase_refused_account_rows(integer) TO circles_app_runtime;
COMMIT;
