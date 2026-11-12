-- B37 / DB-16: PREPARED ONLY. Installing this approved payload schedules future deletion.
-- No purge runs during this migration. Job 7 and jobs 1-6 are never changed.
-- Rollback: operations/remediation/dbpolicy-owner-runbook.md (stop named job first;
-- expired-row deletion cannot be reversed by DDL rollback).
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1',0));
DO $approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
     OR pg_catalog.current_setting('circles.dbpolicy_approval',true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Retention requires explicit postgres owner approval';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobid=7 AND schedule='15 3 * * *' AND username='postgres' AND active)
     OR (SELECT count(*) FROM cron.job WHERE jobid BETWEEN 1 AND 7) <> 7 THEN
    RAISE EXCEPTION 'Existing cron baseline drift';
  END IF;
  IF COALESCE(pg_catalog.current_setting('cron.timezone',true),'') NOT IN ('UTC','GMT','Etc/UTC') THEN
    RAISE EXCEPTION 'Retention schedule requires a verified UTC cron timezone';
  END IF;
END;
$approval$;
-- PG17 pg_get_functiondef fingerprints cover body, arguments/defaults, return shape,
-- language, SECURITY DEFINER and SET options. Only absence or this exact installed
-- version is accepted; owner/ACL and unexpected overloads are checked separately.
-- Do not update a fingerprint to bless an unknown installed routine.
DO $routine_drift$
DECLARE r record; p record; expected_oid oid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('guard_oauth_expiry_delete','circles_retention.guard_oauth_expiry_delete()',
      '0e7e20b438a517d5f6affe46425afb08cf86e6add03f680f4483edba609b89d0'),
    ('purge_security_state','circles_retention.purge_security_state(boolean,integer)',
      '17d566a25714ae663aab70a57ca9474e1c79e664df4a7216cb1274ccac6be9c6')
  ) AS expected(routine_name,signature,fingerprint) LOOP
    expected_oid := pg_catalog.to_regprocedure(r.signature);
    FOR p IN SELECT f.* FROM pg_catalog.pg_proc f JOIN pg_catalog.pg_namespace n ON n.oid=f.pronamespace
      WHERE n.nspname='circles_retention' AND f.proname=r.routine_name
    LOOP
      IF p.oid IS DISTINCT FROM expected_oid OR p.prokind<>'f' OR p.proowner<>'postgres'::regrole
        OR p.proacl IS DISTINCT FROM ARRAY['postgres=X/postgres']::aclitem[]
        OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex')<>r.fingerprint THEN
        RAISE EXCEPTION 'Retention routine definition/owner/ACL/overload drift: %',r.signature;
      END IF;
    END LOOP;
  END LOOP;
  SELECT t.* INTO p FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid='circles_auth.oauth_pending_states'::regclass AND t.tgname='oauth_expiry_retention_guard';
  IF FOUND AND (p.tgenabled<>'O' OR p.tgisinternal OR p.tgdeferrable OR p.tginitdeferred
    OR pg_catalog.pg_get_triggerdef(p.oid)<>'CREATE TRIGGER oauth_expiry_retention_guard BEFORE DELETE ON circles_auth.oauth_pending_states FOR EACH ROW EXECUTE FUNCTION circles_retention.guard_oauth_expiry_delete()') THEN
    RAISE EXCEPTION 'OAuth retention trigger drift';
  END IF;
END;
$routine_drift$;
-- Separate schema leaves the closed circles_app table/column/policy inventories unchanged.
CREATE SCHEMA IF NOT EXISTS circles_retention AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA circles_retention FROM PUBLIC,anon,authenticated,service_role,circles_app_runtime,circles_admin_runtime,circles_admin_native_executor;
CREATE TABLE IF NOT EXISTS circles_retention.holds (
  target text NOT NULL CHECK(target IN ('all','sessions','oauth','live')),
  record_key text NOT NULL DEFAULT '*',
  hold_until timestamptz,
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  PRIMARY KEY(target,record_key)
);
ALTER TABLE circles_retention.holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_retention.holds FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE circles_retention.holds FROM PUBLIC,anon,authenticated,service_role,circles_app_runtime,circles_admin_runtime,circles_admin_native_executor;
-- The existing OAuth-start path also deletes expired rows. Enforce the same horizon
-- and holds there without granting runtime read access to the private hold registry.
-- Unexpired single-use consumption remains unchanged; holds are not credential replay.
CREATE OR REPLACE FUNCTION circles_retention.guard_oauth_expiry_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
SET lock_timeout='500ms' SET statement_timeout='5s'
AS $guard$
BEGIN
  IF OLD.expires_at>pg_catalog.statement_timestamp() THEN RETURN OLD; END IF;
  LOCK TABLE circles_retention.holds IN SHARE MODE;
  IF OLD.expires_at>=pg_catalog.statement_timestamp()-interval '24 hours'
    OR EXISTS(SELECT 1 FROM circles_retention.holds h WHERE h.target IN ('all','oauth')
      AND h.record_key IN ('*',OLD.state_fingerprint)
      AND (h.hold_until IS NULL OR h.hold_until>pg_catalog.statement_timestamp())) THEN
    RETURN NULL;
  END IF;
  RETURN OLD;
END;
$guard$;
ALTER FUNCTION circles_retention.guard_oauth_expiry_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_retention.guard_oauth_expiry_delete() FROM PUBLIC,anon,authenticated,service_role,circles_app_runtime,circles_admin_runtime,circles_admin_native_executor;
CREATE OR REPLACE TRIGGER oauth_expiry_retention_guard
BEFORE DELETE ON circles_auth.oauth_pending_states FOR EACH ROW
EXECUTE FUNCTION circles_retention.guard_oauth_expiry_delete();
CREATE OR REPLACE FUNCTION circles_retention.purge_security_state(p_dry_run boolean DEFAULT true,p_batch_size integer DEFAULT 100)
RETURNS TABLE(target text,candidate_count integer,deleted_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
SET lock_timeout='500ms' SET statement_timeout='5s'
AS $purge$
DECLARE ids text[]; cutoff timestamptz := pg_catalog.statement_timestamp(); n integer;
BEGIN
  IF p_dry_run IS NULL OR p_batch_size IS NULL OR p_batch_size<1 OR p_batch_size>100 THEN
    RAISE EXCEPTION 'Expected explicit mode and batch size 1-100';
  END IF;
  -- Serialize hold writes with eligibility evaluation and deletion.
  LOCK TABLE circles_retention.holds IN SHARE MODE;
  SELECT COALESCE(array_agg(s."sessionFingerprint"),ARRAY[]::text[]) INTO ids FROM (
    SELECT a."sessionFingerprint" FROM circles_app."applicationSessions" a
    WHERE a."expiresAt" < cutoff-interval '30 days'
      AND (a."revokedAt" IS NULL OR a."revokedAt" < cutoff-interval '30 days')
      AND NOT EXISTS (SELECT 1 FROM circles_retention.holds h
        WHERE h.target IN ('all','sessions') AND h.record_key IN ('*',a."sessionFingerprint")
          AND (h.hold_until IS NULL OR h.hold_until>cutoff))
      -- Conservatively recognize every revoked record as a potential cutoff marker.
      -- Even a malformed/extended future session keeps its account watermark alive.
      AND NOT (a."revokedAt" IS NOT NULL AND EXISTS (
        SELECT 1 FROM circles_app."applicationSessions" s
        WHERE s."userOpenId"=a."userOpenId" AND s."appId"=a."appId"
          AND s."createdAt"<=a."revokedAt" AND s."expiresAt">cutoff))
    ORDER BY a."expiresAt",a."sessionFingerprint" LIMIT p_batch_size FOR UPDATE SKIP LOCKED
  ) s;
  n:=0;
  IF NOT p_dry_run THEN
    DELETE FROM circles_app."applicationSessions" WHERE "sessionFingerprint"=ANY(ids);
    GET DIAGNOSTICS n=ROW_COUNT;
  END IF;
  RETURN QUERY SELECT 'sessions'::text,cardinality(ids),n;
  SELECT COALESCE(array_agg(s.state_fingerprint),ARRAY[]::text[]) INTO ids FROM (
    SELECT o.state_fingerprint FROM circles_auth.oauth_pending_states o
    WHERE o.expires_at < cutoff-interval '24 hours'
      AND NOT EXISTS (SELECT 1 FROM circles_retention.holds h
        WHERE h.target IN ('all','oauth') AND h.record_key IN ('*',o.state_fingerprint)
          AND (h.hold_until IS NULL OR h.hold_until>cutoff))
    ORDER BY o.expires_at,o.state_fingerprint LIMIT p_batch_size FOR UPDATE SKIP LOCKED
  ) s;
  n:=0;
  IF NOT p_dry_run THEN
    DELETE FROM circles_auth.oauth_pending_states WHERE state_fingerprint=ANY(ids);
    GET DIAGNOSTICS n=ROW_COUNT;
  END IF;
  RETURN QUERY SELECT 'oauth'::text,cardinality(ids),n;
END;
$purge$;
ALTER FUNCTION circles_retention.purge_security_state(boolean,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_retention.purge_security_state(boolean,integer) FROM PUBLIC,anon,authenticated,service_role,circles_app_runtime,circles_admin_runtime,circles_admin_native_executor;
GRANT EXECUTE ON FUNCTION circles_retention.purge_security_state(boolean,integer) TO postgres;
DO $schedule$
DECLARE j record;
BEGIN
  SELECT jobid,schedule,command,username,active,database INTO j
    FROM cron.job WHERE jobname='circles-security-retention-v1';
  IF FOUND THEN
    IF j.schedule<>'45 3 * * *' OR j.command<>'SELECT * FROM circles_retention.purge_security_state(false,100);'
       OR j.username<>'postgres' OR NOT j.active OR j.database<>current_database() THEN
      RAISE EXCEPTION 'Retention cron definition drift';
    END IF;
  ELSE
    PERFORM cron.schedule('circles-security-retention-v1','45 3 * * *',
      'SELECT * FROM circles_retention.purge_security_state(false,100);');
  END IF;
END;
$schedule$;
COMMIT;
