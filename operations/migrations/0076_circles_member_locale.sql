-- Preferred UI locale for a member (en/es), used for push and known server error localisation.
-- APPLIED live on 8 Dec 2026 with postgres owner approval. Do not run it again.
-- Required: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'.
-- Additive column on profiles so unmigrated deployments keep working; the server probes and
-- falls back to English when the column is missing or unset.
--
-- Rollback: ALTER TABLE circles_app.profiles DROP COLUMN "preferredLocale".
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $member_locale$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Member locale preference requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.profiles') IS NULL THEN
    RAISE EXCEPTION 'circles_app.profiles is required first';
  END IF;
END
$member_locale$;

ALTER TABLE circles_app.profiles
  ADD COLUMN IF NOT EXISTS "preferredLocale" varchar(8);

DO $member_locale_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'circles_app.profiles'::pg_catalog.regclass
      AND conname = 'profiles_preferred_locale_check'
  ) THEN
    ALTER TABLE circles_app.profiles
      ADD CONSTRAINT "profiles_preferred_locale_check"
      CHECK ("preferredLocale" IS NULL OR "preferredLocale" IN ('en', 'es'));
  END IF;
END
$member_locale_check$;

COMMIT;
