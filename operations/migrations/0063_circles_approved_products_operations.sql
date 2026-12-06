-- Approved local product operational successor. PREPARED ONLY, not live recovery.
-- Exact two actual full installer cohorts: reviewed old native hold absent/present.
-- Full unchanged b22 source plus0062/G07/G13/G14/G12/parent010/011 prerequisites.
-- No original function, OID, history, cron, row, policy, grant or inventory is replaced.
-- Owner-only helper; app executes the IDENTICAL catalog predicate without ops USAGE.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='2s';
DO $owner_preflight$
BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres'
  OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='postgres' AND NOT rolsuper AND rolcreaterole AND rolbypassrls)
  OR current_setting('circles.dbpolicy_approval',true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
  RAISE EXCEPTION 'approved products operational owner approval required';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1',0));
END;
$owner_preflight$;
CREATE FUNCTION circles_ops.approved_products_catalog_exact()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog SET statement_timeout='15s' SET lock_timeout='2s'
AS $approved_products$BEGIN
 RETURN (WITH captured AS (
WITH namespaces AS (
 SELECT oid,nspname,nspowner,nspacl FROM pg_catalog.pg_namespace WHERE nspname LIKE 'circles\_%' ESCAPE '\'
), rel AS (
 SELECT c.*,n.nspname FROM pg_catalog.pg_class c JOIN namespaces n ON n.oid=c.relnamespace
), funcs AS (
 SELECT p.*,n.nspname FROM pg_catalog.pg_proc p JOIN namespaces n ON n.oid=p.pronamespace
 WHERE NOT (n.nspname='circles_ops' AND p.proname='approved_products_catalog_exact')
), protected_roles AS (
 SELECT r.* FROM pg_catalog.pg_roles r WHERE r.rolname LIKE 'circles\_%' ESCAPE '\'
)
SELECT pg_catalog.jsonb_build_object(
 'schemas',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(nspname,pg_catalog.pg_get_userbyid(nspowner),
   (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable) ORDER BY a.grantor::regrole::text,a.grantee::regrole::text,a.privilege_type,a.is_grantable)
    FROM pg_catalog.aclexplode(COALESCE(nspacl,pg_catalog.acldefault('n',nspowner))) a)) ORDER BY nspname),'[]'::jsonb) FROM namespaces),
 'relations',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(nspname,relname,relkind,pg_catalog.pg_get_userbyid(relowner),relpersistence,relrowsecurity,relforcerowsecurity,reloptions,
   CASE WHEN relkind IN ('r','p','v','m','S','f') THEN (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable) ORDER BY a.grantor::regrole::text,a.grantee::regrole::text,a.privilege_type,a.is_grantable)
    FROM pg_catalog.aclexplode(COALESCE(relacl,pg_catalog.acldefault(CASE WHEN relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,relowner))) a) ELSE NULL END) ORDER BY nspname,relname),'[]'::jsonb) FROM rel),
 'columns',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.nspname,r.relname,a.attnum,a.attname,tn.nspname,t.typname,a.atttypmod,a.attnotnull,a.attidentity,a.attgenerated,a.attisdropped,a.attislocal,a.attinhcount,
   pg_catalog.pg_get_expr(d.adbin,d.adrelid),cn.nspname,co.collname,
   (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.pg_get_userbyid(x.grantor),CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable) ORDER BY x.grantor::regrole::text,x.grantee::regrole::text,x.privilege_type,x.is_grantable) FROM pg_catalog.aclexplode(a.attacl) x)) ORDER BY r.nspname,r.relname,a.attnum),'[]'::jsonb)
  FROM rel r JOIN pg_catalog.pg_attribute a ON a.attrelid=r.oid AND a.attnum>0
  JOIN pg_catalog.pg_type t ON t.oid=a.atttypid JOIN pg_catalog.pg_namespace tn ON tn.oid=t.typnamespace
  LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
  LEFT JOIN pg_catalog.pg_collation co ON co.oid=a.attcollation LEFT JOIN pg_catalog.pg_namespace cn ON cn.oid=co.collnamespace
  WHERE r.relkind IN ('r','p','v','m','f')),
 'constraints',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.nspname,r.relname,c.conname,c.contype,c.convalidated,c.condeferrable,c.condeferred,c.conislocal,c.coninhcount,c.connoinherit,pg_catalog.pg_get_constraintdef(c.oid,true)) ORDER BY r.nspname,r.relname,c.conname),'[]'::jsonb) FROM rel r JOIN pg_catalog.pg_constraint c ON c.conrelid=r.oid),
 'indexes',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.nspname,r.relname,ci.relname,i.indisunique,i.indisprimary,i.indisexclusion,i.indimmediate,i.indisvalid,i.indisready,i.indislive,i.indisreplident,i.indnkeyatts,i.indnatts,pg_catalog.pg_get_indexdef(i.indexrelid)) ORDER BY r.nspname,r.relname,ci.relname),'[]'::jsonb) FROM rel r JOIN pg_catalog.pg_index i ON i.indrelid=r.oid JOIN pg_catalog.pg_class ci ON ci.oid=i.indexrelid),
 'policies',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.nspname,r.relname,p.polname,p.polcmd,p.polpermissive,
   (SELECT pg_catalog.jsonb_agg(CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x) END ORDER BY CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x) END) FROM pg_catalog.unnest(p.polroles) x),pg_catalog.pg_get_expr(p.polqual,p.polrelid),pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY r.nspname,r.relname,p.polname),'[]'::jsonb) FROM rel r JOIN pg_catalog.pg_policy p ON p.polrelid=r.oid),
 'functions',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('schema',p.nspname,'name',p.proname,'arguments',pg_catalog.pg_get_function_identity_arguments(p.oid),'result',pg_catalog.pg_get_function_result(p.oid),'owner',pg_catalog.pg_get_userbyid(p.proowner),'language',l.lanname,'kind',p.prokind,'securityDefiner',p.prosecdef,'volatility',p.provolatile,'strict',p.proisstrict,'leakproof',p.proleakproof,'parallel',p.proparallel,'returnsSet',p.proretset,'cost',p.procost,'rows',p.prorows,'argumentNames',p.proargnames,'argumentModes',p.proargmodes,'defaultArguments',p.pronargdefaults,'config',p.proconfig,
   'bodySha256',pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex'),'definitionSha256',pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex'),
   'acl',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable) ORDER BY a.grantor::regrole::text,a.grantee::regrole::text,a.privilege_type,a.is_grantable) FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a)) ORDER BY p.nspname,p.proname,pg_catalog.pg_get_function_identity_arguments(p.oid)),'[]'::jsonb) FROM funcs p JOIN pg_catalog.pg_language l ON l.oid=p.prolang),
 'triggers',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.nspname,r.relname,t.tgname,t.tgenabled,t.tgdeferrable,t.tginitdeferred,pg_catalog.pg_get_triggerdef(t.oid)) ORDER BY r.nspname,r.relname,t.tgname),'[]'::jsonb) FROM rel r JOIN pg_catalog.pg_trigger t ON t.tgrelid=r.oid WHERE NOT t.tgisinternal),
 'enums',(SELECT COALESCE(pg_catalog.jsonb_agg(item ORDER BY nspname,typname),'[]'::jsonb) FROM (SELECT n.nspname,t.typname,pg_catalog.jsonb_build_array(n.nspname,t.typname,pg_catalog.jsonb_agg(e.enumlabel ORDER BY e.enumsortorder)) item FROM namespaces n JOIN pg_catalog.pg_type t ON t.typnamespace=n.oid JOIN pg_catalog.pg_enum e ON e.enumtypid=t.oid GROUP BY n.nspname,t.typname) q),
 'sequences',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.nspname,r.relname,pg_catalog.format_type(s.seqtypid,NULL),s.seqstart::text,s.seqincrement::text,s.seqmin::text,s.seqmax::text,s.seqcache::text,s.seqcycle,
   (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(n.nspname,c.relname,a.attname,d.deptype) ORDER BY n.nspname,c.relname,a.attname,d.deptype) FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_class c ON c.oid=d.refobjid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum=d.refobjsubid WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=r.oid AND d.refclassid='pg_catalog.pg_class'::regclass AND d.deptype IN ('a','i'))) ORDER BY r.nspname,r.relname),'[]'::jsonb) FROM rel r JOIN pg_catalog.pg_sequence s ON s.seqrelid=r.oid),
 'roles',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls,rolconfig,rolconnlimit,rolvaliduntil) ORDER BY rolname),'[]'::jsonb) FROM protected_roles),
 'roleSettings',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.rolname,CASE WHEN s.setdatabase=0 THEN NULL ELSE d.datname END,s.setconfig) ORDER BY r.rolname,s.setdatabase),'[]'::jsonb) FROM protected_roles r JOIN pg_catalog.pg_db_role_setting s ON s.setrole=r.oid LEFT JOIN pg_catalog.pg_database d ON d.oid=s.setdatabase),
 'memberships',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.pg_get_userbyid(m.roleid),pg_catalog.pg_get_userbyid(m.member),
   CASE WHEN m.roleid IN (SELECT oid FROM protected_roles) AND pg_catalog.pg_get_userbyid(m.member)='postgres' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option THEN 'original_creator_admin_grantor' ELSE pg_catalog.pg_get_userbyid(m.grantor) END,
   m.admin_option,m.inherit_option,m.set_option) ORDER BY pg_catalog.pg_get_userbyid(m.roleid),pg_catalog.pg_get_userbyid(m.member),m.admin_option DESC,pg_catalog.pg_get_userbyid(m.grantor)),'[]'::jsonb) FROM pg_catalog.pg_auth_members m WHERE m.roleid IN (SELECT oid FROM protected_roles) OR m.member IN (SELECT oid FROM protected_roles)),
 'defaultPrivileges',(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.pg_get_userbyid(d.defaclrole),n.nspname,d.defaclobjtype,
   (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable) ORDER BY a.grantor::regrole::text,a.grantee::regrole::text,a.privilege_type,a.is_grantable) FROM pg_catalog.aclexplode(d.defaclacl) a)) ORDER BY pg_catalog.pg_get_userbyid(d.defaclrole),n.nspname,d.defaclobjtype),'[]'::jsonb) FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace n ON n.oid=d.defaclnamespace WHERE d.defaclnamespace IN (SELECT oid FROM namespaces) OR d.defaclrole IN (SELECT oid FROM protected_roles))
) AS value LIMIT 1
)
SELECT COALESCE((
(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'enums')::text,'UTF8')),'hex')='4ef99cd7a13fed299aa4a482079f4b4b0bb0b613b8b1dd84bb859f27f9a7ffb5' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'roles')::text,'UTF8')),'hex')='98abede5ef78ebd43edf8b4223fa82325fb4a4c6e07a7d47bce85fa8caf90e79' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'columns')::text,'UTF8')),'hex')='94d3f934fd4ee8f5c6b8f029a43a68a630b12848c4ddf6ad7123e07d03d8a3ba' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'indexes')::text,'UTF8')),'hex')='54c1a3c09f1ff917797e5b227963149fd2a6bdc60aaeab028f208796bd4375a3' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'schemas')::text,'UTF8')),'hex')='ff5b432634834ee0fdcce5c0473ad2cf64a62a85a9f08d1d73c3cc8686bb7b33' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'policies')::text,'UTF8')),'hex')='1e4ac397971b2fb4b3fe367c7e20d3b4db9937311083645fe790e5ea949d0024' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'triggers')::text,'UTF8')),'hex')='2d5bd3c776f5e8b2022728d4702cbb4b236d0033d6a2971724fe2dc527893d72' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'functions')::text,'UTF8')),'hex')='6f57a9d228d7d8dba94459617337fbdbe4cb64737bb4d41286d6dba45672d01a' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'relations')::text,'UTF8')),'hex')='e2c504778d1e8ddd5cda362ddd264205df3cf26f2ec3c5906a448edf0ebedc48' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'sequences')::text,'UTF8')),'hex')='57de382aabb340d06b93cc24edf126f4c4274543a364d1c3deabec7b428c13aa' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'constraints')::text,'UTF8')),'hex')='ff390f632d3839fa17ee5a8243b0334f1103e95c3fac331a9fae463237d8ec88' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'memberships')::text,'UTF8')),'hex')='d9aaafde7bf32ccc1079f75dba5538a2acfcc9b5aca3001e3aee17e276bf8caa' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'roleSettings')::text,'UTF8')),'hex')='4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'defaultPrivileges')::text,'UTF8')),'hex')='4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945')
 OR
(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'enums')::text,'UTF8')),'hex')='4ef99cd7a13fed299aa4a482079f4b4b0bb0b613b8b1dd84bb859f27f9a7ffb5' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'roles')::text,'UTF8')),'hex')='98abede5ef78ebd43edf8b4223fa82325fb4a4c6e07a7d47bce85fa8caf90e79' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'columns')::text,'UTF8')),'hex')='94d3f934fd4ee8f5c6b8f029a43a68a630b12848c4ddf6ad7123e07d03d8a3ba' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'indexes')::text,'UTF8')),'hex')='54c1a3c09f1ff917797e5b227963149fd2a6bdc60aaeab028f208796bd4375a3' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'schemas')::text,'UTF8')),'hex')='ff5b432634834ee0fdcce5c0473ad2cf64a62a85a9f08d1d73c3cc8686bb7b33' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'policies')::text,'UTF8')),'hex')='9314e08bd91e43c696d6caab60fa00f867bf4517c4cada8c839ff803181ddebe' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'triggers')::text,'UTF8')),'hex')='2d5bd3c776f5e8b2022728d4702cbb4b236d0033d6a2971724fe2dc527893d72' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'functions')::text,'UTF8')),'hex')='1e56ffaed22af031d2579a64e26ffacc84f490e0b9bf23c177735e2c83a01555' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'relations')::text,'UTF8')),'hex')='fa3a752bca2ac5c2df1124a226d8d32db25349b52755ac62aa3c7523d0a99bb0' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'sequences')::text,'UTF8')),'hex')='57de382aabb340d06b93cc24edf126f4c4274543a364d1c3deabec7b428c13aa' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'constraints')::text,'UTF8')),'hex')='ff390f632d3839fa17ee5a8243b0334f1103e95c3fac331a9fae463237d8ec88' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'memberships')::text,'UTF8')),'hex')='d9aaafde7bf32ccc1079f75dba5538a2acfcc9b5aca3001e3aee17e276bf8caa' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'roleSettings')::text,'UTF8')),'hex')='4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945' AND
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((value->'defaultPrivileges')::text,'UTF8')),'hex')='4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945')
) AND current_setting('server_version_num')::integer BETWEEN 170000 AND 179999
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='postgres' AND NOT rolsuper AND rolcreaterole AND rolbypassrls),false) AS ready FROM captured LIMIT 1);
EXCEPTION WHEN query_canceled OR OTHERS THEN RETURN false;
END;
$approved_products$;
ALTER FUNCTION circles_ops.approved_products_catalog_exact() OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_ops.approved_products_catalog_exact()
 FROM PUBLIC,anon,authenticated,service_role,circles_app_runtime,circles_admin_runtime,
 circles_admin_native_executor,circles_admin_report_threshold_reader,circles_admin_feature_reader;
DO $postflight$
BEGIN
 IF NOT circles_ops.approved_products_catalog_exact() THEN
  RAISE EXCEPTION 'approved products operational catalog refused; partial/drifted install is unavailable';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='circles_ops' AND p.proname='approved_products_catalog_exact'
   AND p.proowner='postgres'::regrole AND p.proacl::text='{postgres=X/postgres}') THEN
  RAISE EXCEPTION 'approved products owner-only health ACL refused';
 END IF;
END;
$postflight$;
COMMIT;
