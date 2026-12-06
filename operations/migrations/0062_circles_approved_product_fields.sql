-- Approved G13/G14 source fields. PREPARED ONLY; never applied live by this unit.
-- Apply to the exact current49 source cohort, after existing source migrations through0060
-- (and0061 operational installation where used), before approved Admin008/009 and app0063.
-- Explicit owner approval: SET circles.dbpolicy_approval='DBPOLICY_OWNER_APPROVED_V1'.
-- Only two NOT NULL DEFAULT false columns are added. No auth/role/age/visibility rewrite.
-- Runtime INSERT/UPDATE is narrowed from table to EXACT PRE-EXISTING columns because
-- table grants would implicitly authorize self-approval/unpause on newly added columns.
-- Reads, DELETE, native/Admin old grants, owners, FORCE/RLS, policies and history stay intact.
-- Replays are read-only verification. A partial install or metadata/ACL drift is refused;
-- no IF NOT EXISTS repair, permissive extra-column allowance, grant CASCADE or live receipt.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1',0));
DO $approved_product_fields$
DECLARE
  expected jsonb := '{"circles":[{"name":"id","type":"integer","default":null,"identity":"BY DEFAULT","nullable":"NO","udt_name":"int4","maxLength":null,"udt_schema":"pg_catalog"},{"name":"ownerId","type":"integer","default":null,"identity":null,"nullable":"NO","udt_name":"int4","maxLength":null,"udt_schema":"pg_catalog"},{"name":"name","type":"character varying","default":null,"identity":null,"nullable":"NO","udt_name":"varchar","maxLength":140,"udt_schema":"pg_catalog"},{"name":"description","type":"text","default":null,"identity":null,"nullable":"NO","udt_name":"text","maxLength":null,"udt_schema":"pg_catalog"},{"name":"category","type":"character varying","default":null,"identity":null,"nullable":"NO","udt_name":"varchar","maxLength":80,"udt_schema":"pg_catalog"},{"name":"privacy","type":"USER-DEFINED","default":"''public''::circles_app.circle_privacy","identity":null,"nullable":"NO","udt_name":"circle_privacy","maxLength":null,"udt_schema":"circles_app"},{"name":"image","type":"character varying","default":"''''::character varying","identity":null,"nullable":"NO","udt_name":"varchar","maxLength":2048,"udt_schema":"pg_catalog"},{"name":"color","type":"character varying","default":"''#ED604A''::character varying","identity":null,"nullable":"NO","udt_name":"varchar","maxLength":32,"udt_schema":"pg_catalog"},{"name":"createdAt","type":"timestamp with time zone","default":"now()","identity":null,"nullable":"NO","udt_name":"timestamptz","maxLength":null,"udt_schema":"pg_catalog"},{"name":"updatedAt","type":"timestamp with time zone","default":"now()","identity":null,"nullable":"NO","udt_name":"timestamptz","maxLength":null,"udt_schema":"pg_catalog"},{"name":"welcomeMessage","type":"text","default":"''''::text","identity":null,"nullable":"NO","udt_name":"text","maxLength":null,"udt_schema":"pg_catalog"},{"name":"rules","type":"jsonb","default":"''[]''::jsonb","identity":null,"nullable":"NO","udt_name":"jsonb","maxLength":null,"udt_schema":"pg_catalog"},{"name":"pinnedPostId","type":"integer","default":null,"identity":null,"nullable":"YES","udt_name":"int4","maxLength":null,"udt_schema":"pg_catalog"},{"name":"space","type":"character varying","default":null,"identity":null,"nullable":"YES","udt_name":"varchar","maxLength":8,"udt_schema":"pg_catalog"}],"users":[{"name":"id","type":"integer","default":null,"identity":"BY DEFAULT","nullable":"NO","udt_name":"int4","maxLength":null,"udt_schema":"pg_catalog"},{"name":"openId","type":"character varying","default":null,"identity":null,"nullable":"NO","udt_name":"varchar","maxLength":64,"udt_schema":"pg_catalog"},{"name":"name","type":"text","default":null,"identity":null,"nullable":"YES","udt_name":"text","maxLength":null,"udt_schema":"pg_catalog"},{"name":"email","type":"character varying","default":null,"identity":null,"nullable":"YES","udt_name":"varchar","maxLength":320,"udt_schema":"pg_catalog"},{"name":"loginMethod","type":"character varying","default":null,"identity":null,"nullable":"YES","udt_name":"varchar","maxLength":64,"udt_schema":"pg_catalog"},{"name":"role","type":"USER-DEFINED","default":"''user''::circles_app.user_role","identity":null,"nullable":"NO","udt_name":"user_role","maxLength":null,"udt_schema":"circles_app"},{"name":"createdAt","type":"timestamp with time zone","default":"now()","identity":null,"nullable":"NO","udt_name":"timestamptz","maxLength":null,"udt_schema":"pg_catalog"},{"name":"updatedAt","type":"timestamp with time zone","default":"now()","identity":null,"nullable":"NO","udt_name":"timestamptz","maxLength":null,"udt_schema":"pg_catalog"},{"name":"lastSignedIn","type":"timestamp with time zone","default":"now()","identity":null,"nullable":"NO","udt_name":"timestamptz","maxLength":null,"udt_schema":"pg_catalog"}]}'::jsonb;
  table_name text;
  field_name text;
  actual jsonb;
  column_list text;
  relation_oid oid;
  installed integer;
  had_insert boolean;
  had_update boolean;
  insert_option boolean;
  update_option boolean;
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval',true)
       IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Approved product fields require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.users') IS NULL
    OR pg_catalog.to_regclass('circles_app.circles') IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='circles_app_runtime'
      AND NOT rolsuper AND NOT rolcanlogin AND NOT rolbypassrls AND NOT rolcreaterole) THEN
    RAISE EXCEPTION 'Approved product fields require the restricted current49 source runtime';
  END IF;
  LOCK TABLE circles_app.users, circles_app.circles IN ACCESS EXCLUSIVE MODE;
  SELECT count(*) INTO installed FROM pg_catalog.pg_attribute
  WHERE ((attrelid='circles_app.users'::pg_catalog.regclass AND attname='operatorVerified')
      OR (attrelid='circles_app.circles'::pg_catalog.regclass AND attname='paused'))
    AND attnum>0 AND NOT attisdropped;
  IF installed NOT IN (0,2) THEN
    RAISE EXCEPTION 'Approved product fields refuse partial installation';
  END IF;
  FOREACH table_name IN ARRAY ARRAY['users','circles'] LOOP
    relation_oid := pg_catalog.to_regclass(pg_catalog.format('circles_app.%I',table_name));
    field_name := CASE WHEN table_name='users' THEN 'operatorVerified' ELSE 'paused' END;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid=relation_oid
      AND relkind='r' AND relowner=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='postgres')
      AND relrowsecurity AND relforcerowsecurity) THEN
      RAISE EXCEPTION 'Approved product fields refuse owner/FORCE/RLS drift on %',table_name;
    END IF;
    SELECT jsonb_agg(jsonb_build_object(
      'name',a.attname,'type',CASE WHEN t.typtype='e' THEN 'USER-DEFINED'
        ELSE pg_catalog.format_type(a.atttypid,NULL) END,
      'default',pg_catalog.pg_get_expr(d.adbin,d.adrelid),
      'identity',CASE a.attidentity WHEN 'a' THEN 'ALWAYS' WHEN 'd' THEN 'BY DEFAULT' ELSE NULL END,
      'nullable',CASE WHEN a.attnotnull THEN 'NO' ELSE 'YES' END,
      'udt_name',t.typname,'udt_schema',tn.nspname,
      'maxLength',CASE WHEN t.typname IN ('varchar','bpchar') THEN a.atttypmod-4 ELSE NULL END)
      ORDER BY a.attnum) INTO actual
    FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid=a.atttypid
    JOIN pg_catalog.pg_namespace tn ON tn.oid=t.typnamespace
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE a.attrelid=relation_oid AND a.attnum>0 AND NOT a.attisdropped AND a.attname<>field_name;
    IF actual IS DISTINCT FROM expected->table_name THEN
      RAISE EXCEPTION 'Approved product fields refuse current49 old-column drift on %',table_name;
    END IF;
    IF installed=2 AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=relation_oid AND a.attname=field_name AND NOT a.attisdropped
        AND a.atttypid='pg_catalog.bool'::pg_catalog.regtype AND a.attnotnull
        AND a.attidentity='' AND a.attgenerated=''
        AND pg_catalog.pg_get_expr(d.adbin,d.adrelid)='false'
    ) THEN
      RAISE EXCEPTION 'Approved product fields refuse product-column drift on %',table_name;
    END IF;
    -- Actual current49 authorizes every old column. A narrowed/missing pre-existing
    -- permission is drift, not permission to grant a new capability during repair.
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
      WHERE a.attrelid=relation_oid AND a.attnum>0 AND NOT a.attisdropped AND a.attname<>field_name
        AND (NOT pg_catalog.has_column_privilege('circles_app_runtime',relation_oid,a.attnum,'INSERT')
          OR NOT pg_catalog.has_column_privilege('circles_app_runtime',relation_oid,a.attnum,'UPDATE'))) THEN
      RAISE EXCEPTION 'Approved product fields refuse old-column runtime ACL drift on %',table_name;
    END IF;
    IF installed=0 THEN
      SELECT string_agg(pg_catalog.format('%I',a.attname),',' ORDER BY a.attnum) INTO column_list
      FROM pg_catalog.pg_attribute a
      WHERE a.attrelid=relation_oid AND a.attnum>0 AND NOT a.attisdropped;
      SELECT COALESCE(bool_or(x.privilege_type='INSERT'),false),
        COALESCE(bool_or(x.privilege_type='UPDATE'),false),
        COALESCE(bool_or(x.privilege_type='INSERT' AND x.is_grantable),false),
        COALESCE(bool_or(x.privilege_type='UPDATE' AND x.is_grantable),false)
      INTO had_insert,had_update,insert_option,update_option
      FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) x
      WHERE c.oid=relation_oid AND x.grantee=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='circles_app_runtime');
      EXECUTE pg_catalog.format('ALTER TABLE circles_app.%I ADD COLUMN %I boolean NOT NULL DEFAULT false',table_name,field_name);
      EXECUTE pg_catalog.format('REVOKE INSERT,UPDATE ON TABLE circles_app.%I FROM circles_app_runtime',table_name);
      IF had_insert THEN
        EXECUTE pg_catalog.format('GRANT INSERT (%s) ON circles_app.%I TO circles_app_runtime%s',
          column_list,table_name,CASE WHEN insert_option THEN ' WITH GRANT OPTION' ELSE '' END);
      END IF;
      IF had_update THEN
        EXECUTE pg_catalog.format('GRANT UPDATE (%s) ON circles_app.%I TO circles_app_runtime%s',
          column_list,table_name,CASE WHEN update_option THEN ' WITH GRANT OPTION' ELSE '' END);
      END IF;
    END IF;
    -- Inherited/PUBLIC/owner grants cannot be neutralized with a column REVOKE.
    -- Refuse and roll back rather than silently claim the new field is protected.
    IF pg_catalog.has_column_privilege('circles_app_runtime',relation_oid,field_name,'INSERT')
      OR pg_catalog.has_column_privilege('circles_app_runtime',relation_oid,field_name,'UPDATE') THEN
      RAISE EXCEPTION 'Approved product fields refuse effective runtime product write privileges on %',table_name;
    END IF;
  END LOOP;
END
$approved_product_fields$;
COMMIT;
