-- B29 / DB-01: prepared only; do not apply without exact owner approval.
-- Supersedes the unapplied DB01 self-read candidate, not applied migration history.
-- No rows, private schemas, defaults, provider objects or existing DML policies change.
-- Rollback: operations/remediation/dbpolicy-owner-runbook.md; restore only captured,
-- separately approved policy/ACL state, never broad browser access by default.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $privacy$
DECLARE
  t text; r record; c record; relation oid;
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
     OR pg_catalog.current_setting('circles.dbpolicy_approval', true)
        IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'DB policy preparation requires explicit postgres owner approval';
  END IF;
  FOREACH t IN ARRAY ARRAY['circles','profiles','follows'] LOOP
    relation := pg_catalog.to_regclass(pg_catalog.format('public.%I',t));
    IF relation IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class WHERE oid=relation AND relkind='r'
        AND relowner='postgres'::regrole AND relrowsecurity
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=relation
        AND attname=CASE WHEN t='follows' THEN 'follower_id' ELSE 'id' END
        AND atttypid='uuid'::regtype AND attnotnull AND NOT attisdropped
    ) THEN RAISE EXCEPTION 'Legacy table contract drift: %', t; END IF;
    -- Remove direct table and column grants to every non-operational grantee,
    -- not just authenticated: future accidental grants are also blocked by RLS.
    FOR r IN SELECT DISTINCT a.grantee FROM pg_catalog.pg_class p,
      LATERAL pg_catalog.aclexplode(COALESCE(p.relacl,pg_catalog.acldefault('r',p.relowner))) a
      WHERE p.oid=relation AND a.grantee NOT IN ('postgres'::regrole,'service_role'::regrole)
    LOOP
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM %s',t,
        CASE WHEN r.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(r.grantee)) END);
    END LOOP;
    FOR c IN SELECT attname,attacl FROM pg_catalog.pg_attribute
      WHERE attrelid=relation AND attnum>0 AND NOT attisdropped AND attacl IS NOT NULL
    LOOP
      FOR r IN SELECT DISTINCT grantee FROM pg_catalog.aclexplode(c.attacl)
        WHERE grantee NOT IN ('postgres'::regrole,'service_role'::regrole)
      LOOP
        EXECUTE pg_catalog.format('REVOKE ALL (%I) ON TABLE public.%I FROM %s',c.attname,t,
          CASE WHEN r.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(r.grantee)) END);
      END LOOP;
    END LOOP;
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,circles_app_runtime',t);
    EXECUTE pg_catalog.format('GRANT SELECT ON TABLE public.%I TO service_role',t);
    -- Preserve the historical policy identities, but recommend no browser reads.
    FOR r IN SELECT polname FROM pg_catalog.pg_policy WHERE polrelid=relation
      AND polname IN ('Signed in members can discover circle listings','Profiles are visible to signed in members','Members see follows')
    LOOP EXECUTE pg_catalog.format('ALTER POLICY %I ON public.%I USING (false)',r.polname,t); END LOOP;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid=relation
      AND polname='legacy_operational_read_only') THEN
      IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid=relation
        AND polname='legacy_operational_read_only' AND polcmd='r' AND NOT polpermissive
        AND polroles=ARRAY[0::oid] AND pg_catalog.pg_get_expr(polqual,polrelid)=
          '(CURRENT_USER = ANY (ARRAY[''postgres''::name, ''service_role''::name]))') THEN
        RAISE EXCEPTION 'Legacy restrictive policy drift: %',t;
      END IF;
    ELSE
      EXECUTE pg_catalog.format('CREATE POLICY legacy_operational_read_only ON public.%I AS RESTRICTIVE FOR SELECT TO PUBLIC USING (CURRENT_USER = ANY (ARRAY[''postgres''::name,''service_role''::name]))',t);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid=relation
      AND polname='legacy_service_role_read') THEN
      EXECUTE pg_catalog.format('CREATE POLICY legacy_service_role_read ON public.%I FOR SELECT TO service_role USING(true)',t);
    ELSIF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid=relation
      AND polname='legacy_service_role_read' AND polcmd='r' AND polpermissive
      AND polroles=ARRAY['service_role'::regrole::oid] AND pg_catalog.pg_get_expr(polqual,polrelid)='true') THEN
      RAISE EXCEPTION 'Legacy service read policy drift: %',t;
    END IF;
    IF pg_catalog.has_any_column_privilege('anon',relation,'SELECT')
       OR pg_catalog.has_any_column_privilege('authenticated',relation,'SELECT')
       OR pg_catalog.has_any_column_privilege('circles_app_runtime',relation,'SELECT') THEN
      RAISE EXCEPTION 'Legacy effective read privilege drift: %',t;
    END IF;
  END LOOP;
END;
$privacy$;
COMMIT;
