-- APPLIED live on 1 Dec 2026 as migration version 20261201051714. Do not run it again.
-- Phase 1 safety (14 Nov 2026), item 1: Teen Space / Adult Space age model.
-- Needs explicit postgres owner approval (see the guard below). Apply only through the reviewed private PostgreSQL migration
-- process, after 0036. Safe to re-run: every statement is IF NOT EXISTS / guarded.
--
-- What it does
--   * circles_app."userAgeRecords": one server-held age record per user (private date of birth,
--     verification method/status). The runtime role may SELECT and INSERT only, so the app can
--     never edit a stored date of birth. Bands are derived from the date on every read.
--   * circles_app.circles.space: 'teen' | 'adult', fixed when a circle is created. Existing circles
--     stay NULL (hidden from everyone) until their owner completes the age step, which assigns
--     the owner's band to their own NULL-space circles.
--   * A trigger stops a circle's space being changed once it is set.
--
-- Rollback (only before any user has completed the age step):
--   DROP TRIGGER IF EXISTS circles_space_immutable ON circles_app.circles;
--   DROP FUNCTION IF EXISTS circles_app.circles_space_immutable();
--   ALTER TABLE circles_app.circles DROP COLUMN IF EXISTS space;
--   DROP TABLE IF EXISTS circles_app."userAgeRecords";
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $owner_approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Age spaces requires explicit postgres owner approval (SET circles.dbpolicy_approval = ''DBPOLICY_OWNER_APPROVED_V1'' in the same session)';
  END IF;
END
$owner_approval$;

SELECT pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('circles_app.age_spaces_v1'::text, 0)
);

DO $age_spaces_prerequisites$
BEGIN
  IF pg_catalog.to_regclass('circles_app.users') IS NULL
     OR pg_catalog.to_regclass('circles_app.circles') IS NULL THEN
    RAISE EXCEPTION 'circles_app users and circles are required before 0037_circles_age_spaces';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'circles_app_runtime') THEN
    RAISE EXCEPTION 'circles_app_runtime role is required before 0037_circles_age_spaces';
  END IF;
END;
$age_spaces_prerequisites$;

CREATE TABLE IF NOT EXISTS circles_app."userAgeRecords" (
  "userId" integer PRIMARY KEY REFERENCES circles_app.users(id) ON DELETE CASCADE,
  "dateOfBirth" date,
  status varchar(24) NOT NULL,
  "verificationMethod" varchar(32) NOT NULL,
  "verificationStatus" varchar(16) NOT NULL,
  "declaredAt" timestamptz NOT NULL DEFAULT now(),
  -- Refusals only: SHA-256 of the lowercased sign-in email (never the address), so a refusal also
  -- binds any other account with the same email. The refused account keeps this row as a shell.
  "emailHash" char(64),
  CONSTRAINT user_age_records_email_hash_check
    CHECK ("emailHash" IS NULL OR ("emailHash" ~ '^[0-9a-f]{64}$' AND status = 'refused_under_minimum')),
  CONSTRAINT user_age_records_status_check
    CHECK (status IN ('accepted', 'refused_under_minimum')),
  CONSTRAINT user_age_records_verification_status_check
    CHECK ("verificationStatus" IN ('self_declared', 'verified', 'pending')),
  CONSTRAINT user_age_records_dob_presence_check
    CHECK ((status = 'accepted') = ("dateOfBirth" IS NOT NULL)),
  -- Defence in depth: an accepted record can never hold an under-16 date of birth.
  CONSTRAINT user_age_records_minimum_age_check
    CHECK ("dateOfBirth" IS NULL OR "dateOfBirth" <= ("declaredAt" AT TIME ZONE 'UTC')::date - interval '16 years')
);

CREATE INDEX IF NOT EXISTS user_age_records_email_hash_idx
  ON circles_app."userAgeRecords" ("emailHash") WHERE "emailHash" IS NOT NULL;

ALTER TABLE circles_app.circles ADD COLUMN IF NOT EXISTS space varchar(8);

DO $circles_space_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'circles_space_check'
      AND conrelid = 'circles_app.circles'::pg_catalog.regclass
  ) THEN
    ALTER TABLE circles_app.circles
      ADD CONSTRAINT circles_space_check CHECK (space IS NULL OR space IN ('teen', 'adult'));
  END IF;
END;
$circles_space_check$;

CREATE INDEX IF NOT EXISTS circles_space_idx ON circles_app.circles (space);

CREATE OR REPLACE FUNCTION circles_app.circles_space_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $circles_space_immutable$
BEGIN
  IF OLD.space IS NOT NULL AND NEW.space IS DISTINCT FROM OLD.space THEN
    RAISE EXCEPTION 'A circle''s age space cannot be changed once set'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$circles_space_immutable$;

ALTER FUNCTION circles_app.circles_space_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_app.circles_space_immutable() FROM PUBLIC;

DROP TRIGGER IF EXISTS circles_space_immutable ON circles_app.circles;
CREATE TRIGGER circles_space_immutable
  BEFORE UPDATE OF space ON circles_app.circles
  FOR EACH ROW EXECUTE FUNCTION circles_app.circles_space_immutable();

ALTER TABLE circles_app."userAgeRecords" OWNER TO postgres;
REVOKE ALL ON TABLE circles_app."userAgeRecords" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE circles_app."userAgeRecords" FROM circles_app_runtime;
-- SELECT and INSERT only: a stored date of birth cannot be edited or deleted by the app.
GRANT SELECT, INSERT ON TABLE circles_app."userAgeRecords" TO circles_app_runtime;

ALTER TABLE circles_app."userAgeRecords" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."userAgeRecords" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_user_age_records_policy ON circles_app."userAgeRecords";
CREATE POLICY runtime_user_age_records_policy
  ON circles_app."userAgeRecords"
  FOR ALL TO circles_app_runtime
  USING (true) WITH CHECK (true);

COMMIT;
