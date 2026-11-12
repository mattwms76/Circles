-- B30/B35 PREPARED ONLY. Requires a verifier supplied privately by the local helper.
-- Never put plaintext passwords in SQL or commit generated files. No shared-key rotation.
-- Rollback: operations/remediation/dbpolicy-owner-runbook.md; revert only the approved
-- app consumer, disable/revoke this dedicated login, never rotate shared credentials.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1',0));
DO $activate$
DECLARE r pg_catalog.pg_roles%ROWTYPE; runtime pg_catalog.pg_roles%ROWTYPE;
  verifier text:=pg_catalog.current_setting('circles.app_login_scram_verifier',true);
BEGIN
  IF session_user<>'postgres' OR current_user<>'postgres' OR current_database()<>'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval',true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Dedicated login activation requires explicit postgres owner approval';
  END IF;
  IF verifier IS NULL OR verifier !~ '^SCRAM-SHA-256\$32768:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$' THEN
    RAISE EXCEPTION 'A precomputed SCRAM-SHA-256 verifier is required';
  END IF;
  SELECT * INTO r FROM pg_catalog.pg_roles WHERE rolname='circles_app_login';
  IF NOT FOUND OR r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR r.rolconfig IS NOT NULL THEN
    RAISE EXCEPTION 'Staged app login capability drift';
  END IF;
  SELECT * INTO runtime FROM pg_catalog.pg_roles WHERE rolname='circles_app_runtime';
  IF NOT FOUND OR runtime.rolcanlogin OR runtime.rolsuper OR runtime.rolinherit OR runtime.rolcreatedb OR runtime.rolcreaterole OR runtime.rolreplication OR runtime.rolbypassrls
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=runtime.oid)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=r.oid AND
      (roleid<>runtime.oid OR admin_option OR inherit_option OR NOT set_option)) THEN
    RAISE EXCEPTION 'Dedicated login membership path drift';
  END IF;
  -- Refuse any private object ownership or direct privilege; never silently adapt it.
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_namespace WHERE nspowner=r.oid)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE relowner=r.oid)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc WHERE proowner=r.oid)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class p,LATERAL pg_catalog.aclexplode(p.relacl) a WHERE a.grantee=r.oid)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute p,LATERAL pg_catalog.aclexplode(p.attacl) a WHERE a.grantee=r.oid)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p,LATERAL pg_catalog.aclexplode(p.proacl) a WHERE a.grantee=r.oid)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_namespace p,LATERAL pg_catalog.aclexplode(p.nspacl) a WHERE a.grantee=r.oid) THEN
    RAISE EXCEPTION 'Dedicated login has unreviewed direct object authority';
  END IF;
  -- Inherited PUBLIC access into operational schemas is also a stop condition.
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname IN
    ('circles_admin','circles_ops','circles_publish','circles_auth','circles_retention','circles_media','circles_identity')
    AND pg_catalog.has_schema_privilege(r.oid,n.oid,'USAGE')) THEN
    RAISE EXCEPTION 'Dedicated login has initial operational-schema access';
  END IF;
  -- Exact rerun is a no-op, not an accidental password rotation.
  IF r.rolcanlogin THEN
    IF r.rolconnlimit<>20 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_authid WHERE oid=r.oid AND rolpassword=verifier)
      OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=r.oid AND roleid=runtime.oid AND NOT admin_option AND NOT inherit_option AND set_option) THEN
      RAISE EXCEPTION 'Already-active login differs from approved payload';
    END IF;
  ELSE
    EXECUTE pg_catalog.format('ALTER ROLE circles_app_login LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20 PASSWORD %L',verifier);
    GRANT circles_app_runtime TO circles_app_login WITH ADMIN FALSE,INHERIT FALSE,SET TRUE;
  END IF;
  REVOKE ALL ON DATABASE postgres FROM circles_app_login;
  GRANT CONNECT ON DATABASE postgres TO circles_app_login;
END;
$activate$;
COMMIT;
