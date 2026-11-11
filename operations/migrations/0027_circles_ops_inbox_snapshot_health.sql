-- SOC-03: extend the actual installed daily-health definition without replacing
-- policy/receipt/history fallbacks or cron identity. Pair with 0026 before code.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.inbox-snapshot-health.v1', 0));
DO $inbox_health$
DECLARE
  v_oid oid := pg_catalog.to_regprocedure('circles_ops.run_daily_migration_health()');
  v_before record;
  v_after record;
  v_definition text;
  v_body text;
  v_old_conversations constant text := $anchor$('conversations'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'kind'::pg_catalog.name, 'directKey'::pg_catalog.name, 'circleId'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name])$anchor$;
  v_new_conversations constant text := $anchor$('conversations'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'kind'::pg_catalog.name, 'directKey'::pg_catalog.name, 'circleId'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'inboxCreatedXid'::pg_catalog.name])$anchor$;
  v_old_messages constant text := $anchor$('messages'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'conversationId'::pg_catalog.name, 'authorId'::pg_catalog.name, 'text'::pg_catalog.name, 'media'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'clientMessageId'::pg_catalog.name])$anchor$;
  v_new_messages constant text := $anchor$('messages'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'conversationId'::pg_catalog.name, 'authorId'::pg_catalog.name, 'text'::pg_catalog.name, 'media'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'clientMessageId'::pg_catalog.name, 'inboxCreatedXid'::pg_catalog.name])$anchor$;
BEGIN
  IF v_oid IS NULL THEN RAISE EXCEPTION 'Inbox health requires an installed daily health contract'; END IF;
  SELECT p.oid, p.proowner, p.proacl, p.prosecdef, p.proconfig, p.prosrc,
         pg_catalog.pg_get_functiondef(p.oid) AS definition
    INTO v_before FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  IF v_before.proowner IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
     OR NOT v_before.prosecdef
     OR v_before.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
     OR pg_catalog.array_to_string(v_before.proacl, ',') IS DISTINCT FROM 'postgres=X/postgres' THEN
    RAISE EXCEPTION 'Inbox health baseline security metadata drifted';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_attribute
        WHERE attrelid IN ('circles_app.conversations'::regclass, 'circles_app.messages'::regclass)
          AND attname = 'inboxCreatedXid' AND atttypid = 'bigint'::regtype
          AND attnotnull AND NOT attisdropped) <> 2 THEN
    RAISE EXCEPTION 'Inbox health requires the paired insertion eligibility fields';
  END IF;
  -- Fail on absent/non-unique anchors, never overwrite an unknown wrapper wholesale.
  IF pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_conversations)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_messages)) <> 2 THEN
    RAISE EXCEPTION 'Inbox health ordered column anchors are absent or non-unique';
  END IF;
  v_definition := pg_catalog.replace(pg_catalog.replace(v_before.definition, v_old_conversations, v_new_conversations), v_old_messages, v_new_messages);
  v_body := pg_catalog.replace(pg_catalog.replace(v_before.prosrc, v_old_conversations, v_new_conversations), v_old_messages, v_new_messages);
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
    RAISE EXCEPTION 'Inbox health postflight preservation failed';
  END IF;
END;
$inbox_health$;
COMMIT;
