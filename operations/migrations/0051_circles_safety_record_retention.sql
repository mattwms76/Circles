-- Audit remediation (28 Nov 2026): safety records are closed, never erased, by the API role.
-- STATUS: PREPARED ONLY, NOT applied. Needs explicit postgres owner approval (see the guard below).
-- Apply after 0050_circles_bans_and_shares.sql through the reviewed private PostgreSQL migration
-- process. Safe to re-run: every statement is IF NOT EXISTS / guarded / a plain GRANT or REVOKE.
--
-- Deployment order: apply this migration FIRST, then deploy the API that reads "liftedAt". The
-- new API cannot run without the columns. In the short window between the two, the old API's
-- "lift suspension" / "restore content" actions fail with permission denied (their DELETE is
-- revoked) and roll back cleanly; retry them once the new API is live. Nothing else is affected.
--
-- What it does
--   * accountSuspensions and contentTakedowns gain "liftedAt"/"liftedBy". Lifting a suspension
--     or restoring content now stamps those columns instead of deleting the row, so the record of
--     who was suspended or what was taken down, by whom and when, survives the reversal. A row is
--     in force only while "liftedAt" IS NULL; a fresh suspension/takedown re-opens the same row.
--   * The runtime role (circles_app_runtime) loses DELETE and TRUNCATE on accountSuspensions,
--     moderationCases, contentTakedowns and safetyReports. Before this it could silently erase a
--     suspension, a moderation case, a takedown or a report. Account deletion still removes rows
--     through the FK cascades, which run as the table owner.
--   * UPDATE is narrowed to the columns the API writes:
--       accountSuspensions: reason, suspendedBy, createdAt, liftedAt, liftedBy
--       contentTakedowns:   reason, source, takenDownBy, createdAt, liftedAt, liftedBy
--       safetyReports:      reason, status, updatedAt, reviewedBy, reviewedAt, resolutionNote
--     so who filed a report, about whom and about what can no longer be rewritten.
--     moderationCases keeps its existing UPDATE (case status and report aggregation).
--   * circles_app.erase_refused_account_rows (0040) also clears what the runtime role can no
--     longer touch for a refused under-16 shell account: their own suspension row, their id on
--     reports they filed or that were about them, and their id in the circle member audit trail
--     (append-only for the runtime role). Same effect deleting the user row would have had.
--   * circles_ops.health_runs gets FORCE ROW LEVEL SECURITY. Its only policy is the postgres
--     owner policy, so the health job is unaffected; a future non-owner role is no longer exempt.
--
-- Rollback (lifted rows must go first, or they would count as in force again):
--   BEGIN;
--   DELETE FROM circles_app."accountSuspensions" WHERE "liftedAt" IS NOT NULL;
--   DELETE FROM circles_app."contentTakedowns" WHERE "liftedAt" IS NOT NULL;
--   ALTER TABLE circles_app."accountSuspensions" DROP COLUMN "liftedBy", DROP COLUMN "liftedAt";
--   ALTER TABLE circles_app."contentTakedowns" DROP COLUMN "liftedBy", DROP COLUMN "liftedAt";
--   GRANT DELETE ON circles_app."accountSuspensions", circles_app."moderationCases",
--     circles_app."contentTakedowns" TO circles_app_runtime;
--   REVOKE UPDATE ON circles_app."accountSuspensions" FROM circles_app_runtime;
--   GRANT UPDATE ON circles_app."contentTakedowns", circles_app."safetyReports" TO circles_app_runtime;
--   ALTER TABLE circles_ops.health_runs NO FORCE ROW LEVEL SECURITY;
--   -- and re-run the 0040 definition of circles_app.erase_refused_account_rows.
--   COMMIT;
--   ...then redeploy the API that hard-deletes.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $owner_approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Safety record retention requires explicit postgres owner approval (SET circles.dbpolicy_approval = ''DBPOLICY_OWNER_APPROVED_V1'' in the same session)';
  END IF;
END
$owner_approval$;

SELECT pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('circles_app.safety_record_retention_v1'::text, 0)
);

DO $safety_retention_prerequisites$
BEGIN
  IF pg_catalog.to_regclass('circles_app."accountSuspensions"') IS NULL
    OR pg_catalog.to_regclass('circles_app."contentTakedowns"') IS NULL
    OR pg_catalog.to_regclass('circles_app."safetyReports"') IS NULL THEN
    RAISE EXCEPTION '0039_circles_platform_safety must be applied before 0051_circles_safety_record_retention';
  END IF;
  IF pg_catalog.to_regclass('circles_app."moderationCases"') IS NULL THEN
    RAISE EXCEPTION '0012_circles_moderation must be applied before 0051_circles_safety_record_retention';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'circles_app."contentTakedowns"'::pg_catalog.regclass
      AND attname = 'source' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION '0045_circles_takedown_source must be applied before 0051_circles_safety_record_retention';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'circles_app_runtime') THEN
    RAISE EXCEPTION 'circles_app_runtime role is required before 0051_circles_safety_record_retention';
  END IF;
END;
$safety_retention_prerequisites$;

-- 1. Soft-close columns. Existing rows stay in force (liftedAt NULL).
ALTER TABLE circles_app."accountSuspensions"
  ADD COLUMN IF NOT EXISTS "liftedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "liftedBy" integer;
ALTER TABLE circles_app."contentTakedowns"
  ADD COLUMN IF NOT EXISTS "liftedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "liftedBy" integer;

DO $soft_close_constraints$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT * FROM (VALUES
      ('accountSuspensions', 'accountSuspensions_liftedBy_fkey', 'account_suspensions_lifted_by_check'),
      ('contentTakedowns', 'contentTakedowns_liftedBy_fkey', 'content_takedowns_lifted_by_check')
    ) AS t(table_name, fkey_name, check_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conrelid = pg_catalog.format('circles_app.%I', target.table_name)::pg_catalog.regclass
        AND conname = target.fkey_name
    ) THEN
      -- Deleting the admin who lifted it keeps the lift; only who did it is forgotten.
      EXECUTE pg_catalog.format(
        'ALTER TABLE circles_app.%I ADD CONSTRAINT %I FOREIGN KEY ("liftedBy") REFERENCES circles_app.users(id) ON DELETE SET NULL',
        target.table_name, target.fkey_name
      );
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conrelid = pg_catalog.format('circles_app.%I', target.table_name)::pg_catalog.regclass
        AND conname = target.check_name
    ) THEN
      EXECUTE pg_catalog.format(
        'ALTER TABLE circles_app.%I ADD CONSTRAINT %I CHECK ("liftedBy" IS NULL OR "liftedAt" IS NOT NULL)',
        target.table_name, target.check_name
      );
    END IF;
  END LOOP;
END
$soft_close_constraints$;

-- 2. The runtime role can no longer erase safety records.
REVOKE DELETE, TRUNCATE ON TABLE
  circles_app."accountSuspensions",
  circles_app."moderationCases",
  circles_app."contentTakedowns",
  circles_app."safetyReports"
  FROM circles_app_runtime;

-- 3. UPDATE only on the columns the API writes. Revoking the table-level privilege first also
--    clears any column grants, so a re-run converges on exactly this set.
REVOKE UPDATE ON TABLE
  circles_app."accountSuspensions",
  circles_app."contentTakedowns",
  circles_app."safetyReports"
  FROM circles_app_runtime;
GRANT UPDATE ("reason", "suspendedBy", "createdAt", "liftedAt", "liftedBy")
  ON TABLE circles_app."accountSuspensions" TO circles_app_runtime;
GRANT UPDATE ("reason", "source", "takenDownBy", "createdAt", "liftedAt", "liftedBy")
  ON TABLE circles_app."contentTakedowns" TO circles_app_runtime;
GRANT UPDATE ("reason", "status", "updatedAt", "reviewedBy", "reviewedAt", "resolutionNote")
  ON TABLE circles_app."safetyReports" TO circles_app_runtime;

-- 4. Health history obeys its own policy even for a future non-superuser owner. Skipped only
--    where the ops schema was never installed (application-only test fixtures).
DO $health_runs_force_rls$
BEGIN
  IF pg_catalog.to_regclass('circles_ops.health_runs') IS NOT NULL THEN
    ALTER TABLE circles_ops.health_runs FORCE ROW LEVEL SECURITY;
  END IF;
END
$health_runs_force_rls$;

-- 5. The under-16 shell scrub (server/account-service.ts scrubShellAccount) erases what deleting
--    the user row would have. The parts the runtime role may no longer write happen here, as the
--    owner, and only for an account whose age record is a refusal.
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
  -- accountSuspensions."userId" is ON DELETE CASCADE; reporter/subject are ON DELETE SET NULL.
  DELETE FROM circles_app."accountSuspensions" WHERE "userId" = target_user;
  UPDATE circles_app."safetyReports" SET "reporterId" = NULL WHERE "reporterId" = target_user;
  UPDATE circles_app."safetyReports" SET "subjectUserId" = NULL WHERE "subjectUserId" = target_user;
  IF pg_catalog.to_regclass('circles_app."circleMemberAudit"') IS NOT NULL THEN
    EXECUTE 'UPDATE circles_app."circleMemberAudit" SET "actorId" = NULL WHERE "actorId" = $1' USING target_user;
    EXECUTE 'UPDATE circles_app."circleMemberAudit" SET "subjectId" = NULL WHERE "subjectId" = $1' USING target_user;
  END IF;
END;
$erase_refused$;
ALTER FUNCTION circles_app.erase_refused_account_rows(integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_app.erase_refused_account_rows(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION circles_app.erase_refused_account_rows(integer) TO circles_app_runtime;

-- 6. Exact post-state: no erase path is left for the API role.
DO $safety_retention_postcondition$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['accountSuspensions', 'moderationCases', 'contentTakedowns', 'safetyReports'] LOOP
    IF pg_catalog.has_table_privilege('circles_app_runtime', pg_catalog.format('circles_app.%I', table_name), 'DELETE')
      OR pg_catalog.has_table_privilege('circles_app_runtime', pg_catalog.format('circles_app.%I', table_name), 'TRUNCATE') THEN
      RAISE EXCEPTION 'circles_app_runtime can still erase circles_app.%', table_name;
    END IF;
  END LOOP;
  IF pg_catalog.has_column_privilege('circles_app_runtime', 'circles_app."safetyReports"', 'reporterId', 'UPDATE')
    OR pg_catalog.has_column_privilege('circles_app_runtime', 'circles_app."safetyReports"', 'targetId', 'UPDATE')
    OR pg_catalog.has_column_privilege('circles_app_runtime', 'circles_app."accountSuspensions"', 'userId', 'UPDATE')
    OR pg_catalog.has_column_privilege('circles_app_runtime', 'circles_app."contentTakedowns"', 'targetId', 'UPDATE') THEN
    RAISE EXCEPTION 'circles_app_runtime can still rewrite the identity of a safety record';
  END IF;
  IF NOT pg_catalog.has_column_privilege('circles_app_runtime', 'circles_app."accountSuspensions"', 'liftedAt', 'UPDATE')
    OR NOT pg_catalog.has_column_privilege('circles_app_runtime', 'circles_app."contentTakedowns"', 'liftedAt', 'UPDATE')
    OR NOT pg_catalog.has_column_privilege('circles_app_runtime', 'circles_app."safetyReports"', 'status', 'UPDATE') THEN
    RAISE EXCEPTION 'circles_app_runtime is missing an UPDATE the API needs';
  END IF;
END
$safety_retention_postcondition$;

COMMIT;
