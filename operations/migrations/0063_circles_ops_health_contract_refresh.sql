-- APPLIED live on 3 Dec 2026 as migration version 20261203133355, with postgres owner approval.
-- Do not run it again. The guards below are kept as written when it was applied.
-- Refresh the daily health job's expected schema. Since 30 Nov the job has reported drift because
-- it still expects the 27 tables and 20 sequences it was written for. Migrations 0034-0059 added
-- 22 tables, 16 identity sequences and a `space` column on circles, posts and socialUploads.
--
-- This edits the installed function in place, like 0027, so the DB-14 policy contract, marker,
-- history and cron identity are kept. It refuses to run unless the installed body matches the
-- reviewed live body exactly (md5 cb79bdc3473cf886fc86d5d6723f9f52), every anchor appears once, and owner,
-- grants, SECURITY DEFINER and search_path are unchanged afterwards.
--
-- What changes:
-- * required_table_column_shape: exact ordered columns for all 49 tables, and 49 tables in total.
-- * sequence_privileges_restricted and identity sequences: 36 identity sequences.
-- * rls: row-level security required on all 49 tables.
-- * table_privileges: exact runtime grants for the 22 new tables, and none for anon,
--   authenticated, service_role or PUBLIC.
-- Not changed: backend_policies_restricted still covers the original 27 tables. Adding the new
-- tables there needs scripts/circles-database-security-contract.mjs extended first.
-- Expected body md5 after the change: 52a69359c08e179fd19e85c3a63a87e7
-- Approval packet: operations/proposals/apply-0063-health-contract-approval.md

SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.daily-health-contract-refresh.v1', 0));
DO $health_contract_refresh$
DECLARE
  v_oid oid := pg_catalog.to_regprocedure('circles_ops.run_daily_migration_health()');
  v_before record;
  v_after record;
  v_definition text;
  v_body text;
  v_expected_before_md5 constant text := 'cb79bdc3473cf886fc86d5d6723f9f52';
  v_expected_after_md5 constant text := '52a69359c08e179fd19e85c3a63a87e7';
  -- identity_and_extension_declarations
  v_old_1 constant text := $anchor$    'moderationActions'::pg_catalog.name
  ];
  v_api_roles pg_catalog.name[] := ARRAY[$anchor$;
  v_new_1 constant text := $anchor$    'moderationActions'::pg_catalog.name,
    'circleBans'::pg_catalog.name,
    'circleMemberAudit'::pg_catalog.name,
    'contentTakedowns'::pg_catalog.name,
    'devicePushTokens'::pg_catalog.name,
    'directMessageRequests'::pg_catalog.name,
    'liveViewerMutes'::pg_catalog.name,
    'mediaDeletionJobs'::pg_catalog.name,
    'moderationAppeals'::pg_catalog.name,
    'postShares'::pg_catalog.name,
    'safetyAdminActions'::pg_catalog.name,
    'safetyReportAttempts'::pg_catalog.name,
    'safetyReports'::pg_catalog.name,
    'scheduledStreams'::pg_catalog.name,
    'teenGraduationChoices'::pg_catalog.name,
    'userBlocks'::pg_catalog.name,
    'userMutes'::pg_catalog.name
  ];
  -- 0063: tables added by migrations 0034-0059. Exact names, ordered columns, RLS and grants
  -- are checked below. Their policies are not yet in the DB-14 policy contract.
  v_extension_tables pg_catalog.name[] := ARRAY[
    'accountSuspensions'::pg_catalog.name,
    'circleBans'::pg_catalog.name,
    'circleMemberAudit'::pg_catalog.name,
    'contentTakedowns'::pg_catalog.name,
    'devicePushTokens'::pg_catalog.name,
    'directMessageRequests'::pg_catalog.name,
    'liveViewerMutes'::pg_catalog.name,
    'mediaDeletionJobs'::pg_catalog.name,
    'moderationAppeals'::pg_catalog.name,
    'postShares'::pg_catalog.name,
    'postVideoPosters'::pg_catalog.name,
    'rateLimitBuckets'::pg_catalog.name,
    'safetyAdminActions'::pg_catalog.name,
    'safetyReportAttempts'::pg_catalog.name,
    'safetyReports'::pg_catalog.name,
    'scheduledStreams'::pg_catalog.name,
    'teenGraduationChoices'::pg_catalog.name,
    'teenGraduationReminders'::pg_catalog.name,
    'userAgeRecords'::pg_catalog.name,
    'userBlockCutoffs'::pg_catalog.name,
    'userBlocks'::pg_catalog.name,
    'userMutes'::pg_catalog.name
  ];
  v_api_roles pg_catalog.name[] := ARRAY[$anchor$;
  -- circles_space_column
  v_old_2 constant text := $anchor$      ('circles'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'ownerId'::pg_catalog.name, 'name'::pg_catalog.name, 'description'::pg_catalog.name, 'category'::pg_catalog.name, 'privacy'::pg_catalog.name, 'image'::pg_catalog.name, 'color'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'welcomeMessage'::pg_catalog.name, 'rules'::pg_catalog.name, 'pinnedPostId'::pg_catalog.name]),$anchor$;
  v_new_2 constant text := $anchor$      ('circles'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'ownerId'::pg_catalog.name, 'name'::pg_catalog.name, 'description'::pg_catalog.name, 'category'::pg_catalog.name, 'privacy'::pg_catalog.name, 'image'::pg_catalog.name, 'color'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'welcomeMessage'::pg_catalog.name, 'rules'::pg_catalog.name, 'pinnedPostId'::pg_catalog.name, 'space'::pg_catalog.name]),$anchor$;
  -- posts_space_column
  v_old_3 constant text := $anchor$      ('posts'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'authorId'::pg_catalog.name, 'circleId'::pg_catalog.name, 'text'::pg_catalog.name, 'media'::pg_catalog.name, 'mediaType'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name]),$anchor$;
  v_new_3 constant text := $anchor$      ('posts'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'authorId'::pg_catalog.name, 'circleId'::pg_catalog.name, 'text'::pg_catalog.name, 'media'::pg_catalog.name, 'mediaType'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'space'::pg_catalog.name]),$anchor$;
  -- socialUploads_space_column
  v_old_4 constant text := $anchor$      ('socialUploads'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'userId'::pg_catalog.name, 'storageKey'::pg_catalog.name, 'url'::pg_catalog.name, 'mimeType'::pg_catalog.name, 'bytes'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'claimedAt'::pg_catalog.name]),$anchor$;
  v_new_4 constant text := $anchor$      ('socialUploads'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'userId'::pg_catalog.name, 'storageKey'::pg_catalog.name, 'url'::pg_catalog.name, 'mimeType'::pg_catalog.name, 'bytes'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'claimedAt'::pg_catalog.name, 'space'::pg_catalog.name]),$anchor$;
  -- extension_shape_rows
  v_old_5 constant text := $anchor$'createdAt'::pg_catalog.name] )
  ), observed_shape AS ($anchor$;
  v_new_5 constant text := $anchor$'createdAt'::pg_catalog.name] ),
      ('accountSuspensions'::pg_catalog.name, ARRAY['userId'::pg_catalog.name, 'reason'::pg_catalog.name, 'suspendedBy'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('circleBans'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'circleId'::pg_catalog.name, 'userId'::pg_catalog.name, 'bannedBy'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('circleMemberAudit'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'circleId'::pg_catalog.name, 'actorId'::pg_catalog.name, 'subjectId'::pg_catalog.name, 'action'::pg_catalog.name, 'detail'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('contentTakedowns'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'targetType'::pg_catalog.name, 'targetId'::pg_catalog.name, 'reason'::pg_catalog.name, 'takenDownBy'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'source'::pg_catalog.name]),
      ('devicePushTokens'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'userId'::pg_catalog.name, 'expoPushToken'::pg_catalog.name, 'platform'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'installationSecretHash'::pg_catalog.name, 'pushEnabled'::pg_catalog.name]),
      ('directMessageRequests'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'senderId'::pg_catalog.name, 'recipientId'::pg_catalog.name, 'status'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'respondedAt'::pg_catalog.name]),
      ('liveViewerMutes'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'streamId'::pg_catalog.name, 'userId'::pg_catalog.name, 'mutedBy'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('mediaDeletionJobs'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'storageKey'::pg_catalog.name, 'reason'::pg_catalog.name, 'status'::pg_catalog.name, 'attempts'::pg_catalog.name, 'nextAttemptAt'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'confirmedAt'::pg_catalog.name]),
      ('moderationAppeals'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'caseId'::pg_catalog.name, 'authorId'::pg_catalog.name, 'reason'::pg_catalog.name, 'status'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'decidedById'::pg_catalog.name, 'decidedAt'::pg_catalog.name, 'decisionNote'::pg_catalog.name]),
      ('postShares'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'postId'::pg_catalog.name, 'userId'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('postVideoPosters'::pg_catalog.name, ARRAY['postId'::pg_catalog.name, 'poster'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('rateLimitBuckets'::pg_catalog.name, ARRAY['bucketKey'::pg_catalog.name, 'windowStartedAt'::pg_catalog.name, 'attempts'::pg_catalog.name]),
      ('safetyAdminActions'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'adminId'::pg_catalog.name, 'action'::pg_catalog.name, 'targetType'::pg_catalog.name, 'targetId'::pg_catalog.name, 'reportId'::pg_catalog.name, 'note'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('safetyReportAttempts'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'reporterId'::pg_catalog.name, 'targetType'::pg_catalog.name, 'targetId'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('safetyReports'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'reporterId'::pg_catalog.name, 'targetType'::pg_catalog.name, 'targetId'::pg_catalog.name, 'subjectUserId'::pg_catalog.name, 'reason'::pg_catalog.name, 'status'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'reviewedBy'::pg_catalog.name, 'reviewedAt'::pg_catalog.name, 'resolutionNote'::pg_catalog.name]),
      ('scheduledStreams'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'hostId'::pg_catalog.name, 'circleId'::pg_catalog.name, 'title'::pg_catalog.name, 'startsAt'::pg_catalog.name, 'reminderSentAt'::pg_catalog.name, 'startedStreamId'::pg_catalog.name, 'cancelledAt'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('teenGraduationChoices'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'userId'::pg_catalog.name, 'circleId'::pg_catalog.name, 'choice'::pg_catalog.name, 'decidedAt'::pg_catalog.name, 'movedCircleId'::pg_catalog.name, 'movedAt'::pg_catalog.name]),
      ('teenGraduationReminders'::pg_catalog.name, ARRAY['userId'::pg_catalog.name, 'sentAt'::pg_catalog.name]),
      ('userAgeRecords'::pg_catalog.name, ARRAY['userId'::pg_catalog.name, 'dateOfBirth'::pg_catalog.name, 'status'::pg_catalog.name, 'verificationMethod'::pg_catalog.name, 'verificationStatus'::pg_catalog.name, 'declaredAt'::pg_catalog.name, 'emailHash'::pg_catalog.name]),
      ('userBlockCutoffs'::pg_catalog.name, ARRAY['blockerId'::pg_catalog.name, 'blockedId'::pg_catalog.name, 'blockedAt'::pg_catalog.name]),
      ('userBlocks'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'blockerId'::pg_catalog.name, 'blockedId'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('userMutes'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'muterId'::pg_catalog.name, 'mutedId'::pg_catalog.name, 'createdAt'::pg_catalog.name])
  ), observed_shape AS ($anchor$;
  -- shape_predicate
  v_old_6 constant text := $anchor$    pg_catalog.count(observed_shape.relation_oid) = pg_catalog.cardinality(v_expected_tables)
    AND pg_catalog.bool_and(observed_shape.observed_columns = expected_shape.expected_columns)
    AND v_observed_table_count = pg_catalog.cardinality(v_expected_tables)
    INTO v_shape_ok$anchor$;
  v_new_6 constant text := $anchor$    pg_catalog.count(*) = pg_catalog.cardinality(v_expected_tables) + pg_catalog.cardinality(v_extension_tables)
    AND pg_catalog.count(DISTINCT expected_shape.table_name) = pg_catalog.count(*)
    AND pg_catalog.bool_and(expected_shape.table_name = ANY (v_expected_tables || v_extension_tables))
    AND pg_catalog.count(observed_shape.relation_oid) = pg_catalog.count(*)
    AND pg_catalog.bool_and(observed_shape.observed_columns = expected_shape.expected_columns)
    AND v_observed_table_count = pg_catalog.cardinality(v_expected_tables) + pg_catalog.cardinality(v_extension_tables)
    INTO v_shape_ok$anchor$;
  -- rls_coverage
  v_old_7 constant text := $anchor$    pg_catalog.count(*) = pg_catalog.cardinality(v_expected_tables)
    AND pg_catalog.bool_and(relation_catalog.relrowsecurity)
    INTO v_rls_ok
    FROM pg_catalog.pg_class AS relation_catalog
   WHERE relation_catalog.relnamespace = v_app_namespace_oid
     AND relation_catalog.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
     AND relation_catalog.relname = ANY (v_expected_tables);$anchor$;
  v_new_7 constant text := $anchor$    pg_catalog.count(*) = pg_catalog.cardinality(v_expected_tables) + pg_catalog.cardinality(v_extension_tables)
    AND pg_catalog.bool_and(relation_catalog.relrowsecurity)
    INTO v_rls_ok
    FROM pg_catalog.pg_class AS relation_catalog
   WHERE relation_catalog.relnamespace = v_app_namespace_oid
     AND relation_catalog.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
     AND relation_catalog.relname = ANY (v_expected_tables || v_extension_tables);$anchor$;
  -- extension_grants
  v_old_8 constant text := $anchor$    INTO v_table_privileges_ok;$anchor$;
  v_new_8 constant text := $anchor$    AND (
      SELECT pg_catalog.count(*)
      FROM pg_catalog.pg_class AS extension_relation
      WHERE extension_relation.relnamespace = v_app_namespace_oid
        AND extension_relation.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
        AND extension_relation.relname = ANY (v_extension_tables)
    ) = pg_catalog.cardinality(v_extension_tables)
    AND NOT EXISTS (
      WITH extension_grants(table_name, can_select, can_insert, can_update, can_delete) AS (
        VALUES
          ('accountSuspensions'::pg_catalog.name, true, true, false, true),
          ('circleBans'::pg_catalog.name, true, true, true, true),
          ('circleMemberAudit'::pg_catalog.name, true, true, false, false),
          ('contentTakedowns'::pg_catalog.name, true, true, true, true),
          ('devicePushTokens'::pg_catalog.name, true, true, true, true),
          ('directMessageRequests'::pg_catalog.name, true, true, true, true),
          ('liveViewerMutes'::pg_catalog.name, true, true, true, true),
          ('mediaDeletionJobs'::pg_catalog.name, true, true, true, true),
          ('moderationAppeals'::pg_catalog.name, true, true, true, true),
          ('postShares'::pg_catalog.name, true, true, false, true),
          ('postVideoPosters'::pg_catalog.name, true, true, true, true),
          ('rateLimitBuckets'::pg_catalog.name, true, true, true, true),
          ('safetyAdminActions'::pg_catalog.name, true, true, false, false),
          ('safetyReportAttempts'::pg_catalog.name, true, true, false, false),
          ('safetyReports'::pg_catalog.name, true, true, true, false),
          ('scheduledStreams'::pg_catalog.name, true, true, true, true),
          ('teenGraduationChoices'::pg_catalog.name, true, true, true, true),
          ('teenGraduationReminders'::pg_catalog.name, true, true, true, true),
          ('userAgeRecords'::pg_catalog.name, true, true, false, false),
          ('userBlockCutoffs'::pg_catalog.name, true, true, true, true),
          ('userBlocks'::pg_catalog.name, true, true, true, true),
          ('userMutes'::pg_catalog.name, true, true, true, true)
      )
      SELECT 1
      FROM pg_catalog.unnest(v_extension_tables) AS extension_table(table_name)
      LEFT JOIN extension_grants
        ON extension_grants.table_name = extension_table.table_name
      LEFT JOIN pg_catalog.pg_class AS extension_relation
        ON extension_relation.relnamespace = v_app_namespace_oid
       AND extension_relation.relname = extension_table.table_name
       AND extension_relation.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
      WHERE extension_grants.table_name IS NULL
         OR extension_relation.oid IS NULL
         OR pg_catalog.has_table_privilege(v_runtime_role_oid, extension_relation.oid, 'SELECT'::pg_catalog.text) IS DISTINCT FROM extension_grants.can_select
         OR pg_catalog.has_table_privilege(v_runtime_role_oid, extension_relation.oid, 'INSERT'::pg_catalog.text) IS DISTINCT FROM extension_grants.can_insert
         OR pg_catalog.has_table_privilege(v_runtime_role_oid, extension_relation.oid, 'UPDATE'::pg_catalog.text) IS DISTINCT FROM extension_grants.can_update
         OR pg_catalog.has_table_privilege(v_runtime_role_oid, extension_relation.oid, 'DELETE'::pg_catalog.text) IS DISTINCT FROM extension_grants.can_delete
         OR pg_catalog.has_table_privilege(v_runtime_role_oid, extension_relation.oid, 'TRUNCATE'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(v_runtime_role_oid, extension_relation.oid, 'REFERENCES'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(v_runtime_role_oid, extension_relation.oid, 'TRIGGER'::pg_catalog.text)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS extension_relation
      CROSS JOIN pg_catalog.pg_roles AS api_role
      WHERE extension_relation.relnamespace = v_app_namespace_oid
        AND extension_relation.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
        AND extension_relation.relname = ANY (v_extension_tables)
        AND api_role.rolname = ANY (v_api_roles)
        AND (
          pg_catalog.has_table_privilege(api_role.oid, extension_relation.oid, 'SELECT'::pg_catalog.text)
           OR pg_catalog.has_table_privilege(api_role.oid, extension_relation.oid, 'INSERT'::pg_catalog.text)
           OR pg_catalog.has_table_privilege(api_role.oid, extension_relation.oid, 'UPDATE'::pg_catalog.text)
           OR pg_catalog.has_table_privilege(api_role.oid, extension_relation.oid, 'DELETE'::pg_catalog.text)
           OR pg_catalog.has_table_privilege(api_role.oid, extension_relation.oid, 'TRUNCATE'::pg_catalog.text)
           OR pg_catalog.has_table_privilege(api_role.oid, extension_relation.oid, 'REFERENCES'::pg_catalog.text)
           OR pg_catalog.has_table_privilege(api_role.oid, extension_relation.oid, 'TRIGGER'::pg_catalog.text)
        )
    )
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS extension_relation
      CROSS JOIN LATERAL pg_catalog.aclexplode(extension_relation.relacl) AS acl_entry
      WHERE extension_relation.relnamespace = v_app_namespace_oid
        AND extension_relation.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
        AND extension_relation.relname = ANY (v_extension_tables)
        AND acl_entry.grantee = 0
    )
    INTO v_table_privileges_ok;$anchor$;
  -- expected_count_report
  v_old_9 constant text := $anchor$    'expected_app_table_count', pg_catalog.cardinality(v_expected_tables),$anchor$;
  v_new_9 constant text := $anchor$    'expected_app_table_count', pg_catalog.cardinality(v_expected_tables) + pg_catalog.cardinality(v_extension_tables),$anchor$;
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Health contract refresh requires explicit postgres owner approval';
  END IF;
  IF v_oid IS NULL THEN RAISE EXCEPTION 'Health contract refresh requires an installed daily health function'; END IF;
  SELECT p.oid, p.proowner, p.proacl, p.prosecdef, p.proconfig, p.prosrc,
         pg_catalog.pg_get_functiondef(p.oid) AS definition
    INTO v_before FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  IF v_before.proowner IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
     OR NOT v_before.prosecdef
     OR v_before.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
     OR pg_catalog.array_to_string(v_before.proacl, ',') IS DISTINCT FROM 'postgres=X/postgres' THEN
    RAISE EXCEPTION 'Health contract refresh baseline security metadata drifted';
  END IF;
  IF pg_catalog.md5(v_before.prosrc) IS DISTINCT FROM v_expected_before_md5 THEN
    RAISE EXCEPTION 'Health contract refresh baseline body is not the reviewed live body';
  END IF;
  -- Fail on absent or repeated anchors; never overwrite an unknown body wholesale.
  IF false
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_1)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_2)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_3)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_4)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_5)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_6)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_7)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_8)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_9)) <> 2 THEN
    RAISE EXCEPTION 'Health contract refresh anchors are absent or not unique';
  END IF;
  v_definition := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_before.definition, v_old_1, v_new_1), v_old_2, v_new_2), v_old_3, v_new_3), v_old_4, v_new_4), v_old_5, v_new_5), v_old_6, v_new_6), v_old_7, v_new_7), v_old_8, v_new_8), v_old_9, v_new_9);
  v_body := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_before.prosrc, v_old_1, v_new_1), v_old_2, v_new_2), v_old_3, v_new_3), v_old_4, v_new_4), v_old_5, v_new_5), v_old_6, v_new_6), v_old_7, v_new_7), v_old_8, v_new_8), v_old_9, v_new_9);
  IF pg_catalog.md5(v_body) IS DISTINCT FROM v_expected_after_md5 THEN
    RAISE EXCEPTION 'Health contract refresh produced an unreviewed body';
  END IF;
  EXECUTE v_definition;
  SELECT p.oid, p.proowner, p.proacl, p.prosecdef, p.proconfig, p.prosrc,
         pg_catalog.pg_get_functiondef(p.oid) AS definition
    INTO v_after FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  IF v_after.oid IS DISTINCT FROM v_before.oid
     OR v_after.proowner IS DISTINCT FROM v_before.proowner
     OR v_after.proacl IS DISTINCT FROM v_before.proacl
     OR v_after.prosecdef IS DISTINCT FROM v_before.prosecdef
     OR v_after.proconfig IS DISTINCT FROM v_before.proconfig
     OR v_after.prosrc IS DISTINCT FROM v_body
     OR v_after.definition IS DISTINCT FROM v_definition THEN
    RAISE EXCEPTION 'Health contract refresh postflight preservation failed';
  END IF;
END;
$health_contract_refresh$;
COMMIT;
