-- APPLIED live on 2 Dec 2026 as migration version 20261202094133. Do not run it again.
-- Runtime sequence grants and anon/authenticated deny policies for the tables added since 0034.
-- Like 0028-0053, application requires explicit postgres
-- owner approval (SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session).
--
-- Two additive changes, so the newer tables match the convention the first 27 tables follow:
--  1. circles_app_runtime gets USAGE, SELECT on every identity sequence it inserts through
--     (0010, 0012 and 0034-0036 use the same grant). Several later migrations granted nothing or
--     USAGE only.
--  2. Each newer table gets the restrictive circles_app_deny_anon_authenticated policy. RLS is
--     already forced and anon/authenticated have no table grants, so this is defence in depth: a
--     future grant mistake still can't expose rows to the Data API roles.
-- Nothing is dropped, rewritten or narrowed. Grants and policies already present are left alone.
--
-- Rollback: REVOKE USAGE, SELECT on the listed sequences from circles_app_runtime (the runtime
-- inserts identity values through the sequence, so keep USAGE), and DROP POLICY
-- circles_app_deny_anon_authenticated on the listed tables.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $runtime_sequence_grants_and_deny_policies$
DECLARE
  sequence_name text;
  table_name text;
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Runtime sequence grants and deny policies require explicit postgres owner approval';
  END IF;

  FOREACH sequence_name IN ARRAY ARRAY[
    'circleBans_id_seq',
    'circleMemberAudit_id_seq',
    'contentTakedowns_id_seq',
    'directMessageRequests_id_seq',
    'liveViewerMutes_id_seq',
    'postShares_id_seq',
    'safetyAdminActions_id_seq',
    'safetyReports_id_seq',
    'scheduledStreams_id_seq',
    'teenGraduationChoices_id_seq',
    'userBlocks_id_seq',
    'userMutes_id_seq'
  ] LOOP
    IF pg_catalog.to_regclass(pg_catalog.format('circles_app.%I', sequence_name)) IS NULL THEN
      RAISE EXCEPTION 'circles_app.% is required first', sequence_name;
    END IF;
    EXECUTE pg_catalog.format(
      'GRANT USAGE, SELECT ON SEQUENCE circles_app.%I TO circles_app_runtime',
      sequence_name
    );
  END LOOP;

  FOREACH table_name IN ARRAY ARRAY[
    'accountSuspensions',
    'circleBans',
    'circleMemberAudit',
    'contentTakedowns',
    'devicePushTokens',
    'directMessageRequests',
    'liveViewerMutes',
    'mediaDeletionJobs',
    'moderationAppeals',
    'postShares',
    'rateLimitBuckets',
    'safetyAdminActions',
    'safetyReports',
    'scheduledStreams',
    'teenGraduationChoices',
    'teenGraduationReminders',
    'userAgeRecords',
    'userBlockCutoffs',
    'userBlocks',
    'userMutes'
  ] LOOP
    IF pg_catalog.to_regclass(pg_catalog.format('circles_app.%I', table_name)) IS NULL THEN
      RAISE EXCEPTION 'circles_app.% is required first', table_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1
        FROM pg_catalog.pg_policy AS policy_catalog
       WHERE policy_catalog.polrelid = pg_catalog.format('circles_app.%I', table_name)::pg_catalog.regclass
         AND policy_catalog.polname = 'circles_app_deny_anon_authenticated'::pg_catalog.name
    ) THEN
      EXECUTE pg_catalog.format(
        'CREATE POLICY circles_app_deny_anon_authenticated ON circles_app.%I AS RESTRICTIVE '
        'FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
        table_name
      );
    END IF;
  END LOOP;
END
$runtime_sequence_grants_and_deny_policies$;

COMMIT;
