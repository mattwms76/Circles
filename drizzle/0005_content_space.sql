-- APPLIED live outside the tracked migration history: confirmed in the live catalog on
-- 3 Dec 2026. It is safe to re-run, but there is no need to.
-- Record the age space a post, story or upload was created in.
-- Apply this file as the database owner
-- BEFORE deploying the server that reads and writes these columns. Safe to re-run.
--
-- Backfill (also below): a row's space is the author's age band on the UTC date
-- it was created. 18 or older -> adult, 16-17 -> teen, anything else stays NULL.
-- NULL stays hidden from both spaces until a band can be derived. New writes
-- store the author's band at insert time. Rows left NULL still fall back to that
-- same date-of-birth rule in the server, so unbackfilled teen-era content cannot
-- enter Adult Space.
--
-- Rollback:
--   ALTER TABLE circles_app.posts DROP COLUMN IF EXISTS "space";
--   ALTER TABLE circles_app."socialUploads" DROP COLUMN IF EXISTS "space";
--   ALTER TABLE circles_stories.stories DROP COLUMN IF EXISTS "space";
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
DO $owner_approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Content space recording requires explicit postgres owner approval (SET circles.dbpolicy_approval = ''DBPOLICY_OWNER_APPROVED_V1'' in the same session)';
  END IF;
END
$owner_approval$;

SELECT pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('circles_app.content_space_v1'::text, 0)
);

ALTER TABLE circles_app.posts ADD COLUMN IF NOT EXISTS "space" varchar(8);
ALTER TABLE circles_app."socialUploads" ADD COLUMN IF NOT EXISTS "space" varchar(8);

DO $content_space_checks$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'posts_space_check'
  ) THEN
    ALTER TABLE circles_app.posts
      ADD CONSTRAINT posts_space_check
      CHECK ("space" IS NULL OR "space" IN ('teen', 'adult'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'social_uploads_space_check'
  ) THEN
    ALTER TABLE circles_app."socialUploads"
      ADD CONSTRAINT social_uploads_space_check
      CHECK ("space" IS NULL OR "space" IN ('teen', 'adult'));
  END IF;
END
$content_space_checks$;

UPDATE circles_app.posts AS content
SET "space" = CASE
  WHEN age."dateOfBirth" <= ((content."createdAt" AT TIME ZONE 'UTC')::date - make_interval(years => 18)) THEN 'adult'
  WHEN age."dateOfBirth" <= ((content."createdAt" AT TIME ZONE 'UTC')::date - make_interval(years => 16)) THEN 'teen'
  ELSE NULL
END
FROM circles_app."userAgeRecords" AS age
WHERE age."userId" = content."authorId"
  AND content."space" IS NULL
  AND age."dateOfBirth" IS NOT NULL;

UPDATE circles_app."socialUploads" AS content
SET "space" = CASE
  WHEN age."dateOfBirth" <= ((content."createdAt" AT TIME ZONE 'UTC')::date - make_interval(years => 18)) THEN 'adult'
  WHEN age."dateOfBirth" <= ((content."createdAt" AT TIME ZONE 'UTC')::date - make_interval(years => 16)) THEN 'teen'
  ELSE NULL
END
FROM circles_app."userAgeRecords" AS age
WHERE age."userId" = content."userId"
  AND content."space" IS NULL
  AND age."dateOfBirth" IS NOT NULL;

DO $stories_space$
BEGIN
  IF pg_catalog.to_regclass('circles_stories.stories') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE circles_stories.stories ADD COLUMN IF NOT EXISTS "space" varchar(8);
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'stories_space_check'
  ) THEN
    ALTER TABLE circles_stories.stories
      ADD CONSTRAINT stories_space_check
      CHECK ("space" IS NULL OR "space" IN ('teen', 'adult'));
  END IF;
  GRANT INSERT ("space") ON circles_stories.stories TO circles_app_runtime;
  UPDATE circles_stories.stories AS content
  SET "space" = CASE
    WHEN age."dateOfBirth" <= ((content."createdAt" AT TIME ZONE 'UTC')::date - make_interval(years => 18)) THEN 'adult'
    WHEN age."dateOfBirth" <= ((content."createdAt" AT TIME ZONE 'UTC')::date - make_interval(years => 16)) THEN 'teen'
    ELSE NULL
  END
  FROM circles_app."userAgeRecords" AS age
  WHERE age."userId" = content."authorId"
    AND content."space" IS NULL
    AND age."dateOfBirth" IS NOT NULL;
END
$stories_space$;

COMMIT;
