-- users.operatorVerified and circles.paused.
-- APPLIED live on 8 Dec 2026. The app already reads both columns. Migration 0062
-- refuses to add them once later columns exist, so this migration adds the same two
-- NOT NULL DEFAULT false fields and keeps circles_app_runtime from writing them.
-- Do not run it again. A replay verifies the installed columns and write lock.
-- Requires postgres owner approval: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'.
-- Rollback: ALTER TABLE circles_app.users DROP COLUMN "operatorVerified";
--           ALTER TABLE circles_app.circles DROP COLUMN paused;
--           then restore the previous table INSERT/UPDATE grants if they were narrowed.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $product_fields$
DECLARE
  table_name text;
  field_name text;
  column_list text;
  relation_oid oid;
  installed integer;
  had_insert boolean;
  had_update boolean;
  insert_option boolean;
  update_option boolean;
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true)
       IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Product fields require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.users') IS NULL
    OR pg_catalog.to_regclass('circles_app.circles') IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles
      WHERE rolname = 'circles_app_runtime'
        AND NOT rolsuper AND NOT rolcanlogin AND NOT rolbypassrls AND NOT rolcreaterole
    ) THEN
    RAISE EXCEPTION 'Product fields require the restricted source runtime';
  END IF;
  LOCK TABLE circles_app.users, circles_app.circles IN ACCESS EXCLUSIVE MODE;
  SELECT count(*) INTO installed FROM pg_catalog.pg_attribute
  WHERE ((attrelid = 'circles_app.users'::pg_catalog.regclass AND attname = 'operatorVerified')
      OR (attrelid = 'circles_app.circles'::pg_catalog.regclass AND attname = 'paused'))
    AND attnum > 0 AND NOT attisdropped;
  IF installed NOT IN (0, 2) THEN
    RAISE EXCEPTION 'Product fields refuse partial installation';
  END IF;
  FOREACH table_name IN ARRAY ARRAY['users', 'circles'] LOOP
    relation_oid := pg_catalog.to_regclass(pg_catalog.format('circles_app.%I', table_name));
    field_name := CASE WHEN table_name = 'users' THEN 'operatorVerified' ELSE 'paused' END;
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class
      WHERE oid = relation_oid
        AND relkind = 'r'
        AND relowner = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
        AND relrowsecurity AND relforcerowsecurity
    ) THEN
      RAISE EXCEPTION 'Product fields refuse owner/FORCE/RLS drift on %', table_name;
    END IF;
    IF installed = 2 AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = relation_oid AND a.attname = field_name AND NOT a.attisdropped
        AND a.atttypid = 'pg_catalog.bool'::pg_catalog.regtype AND a.attnotnull
        AND a.attidentity = '' AND a.attgenerated = ''
        AND pg_catalog.pg_get_expr(d.adbin, d.adrelid) = 'false'
    ) THEN
      RAISE EXCEPTION 'Product fields refuse product-column drift on %', table_name;
    END IF;
    IF installed = 0 THEN
      SELECT string_agg(pg_catalog.format('%I', a.attname), ',' ORDER BY a.attnum) INTO column_list
      FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = relation_oid AND a.attnum > 0 AND NOT a.attisdropped;
      SELECT COALESCE(bool_or(x.privilege_type = 'INSERT'), false),
        COALESCE(bool_or(x.privilege_type = 'UPDATE'), false),
        COALESCE(bool_or(x.privilege_type = 'INSERT' AND x.is_grantable), false),
        COALESCE(bool_or(x.privilege_type = 'UPDATE' AND x.is_grantable), false)
      INTO had_insert, had_update, insert_option, update_option
      FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) x
      WHERE c.oid = relation_oid
        AND x.grantee = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'circles_app_runtime');
      EXECUTE pg_catalog.format(
        'ALTER TABLE circles_app.%I ADD COLUMN %I boolean NOT NULL DEFAULT false',
        table_name, field_name
      );
      EXECUTE pg_catalog.format(
        'REVOKE INSERT, UPDATE ON TABLE circles_app.%I FROM circles_app_runtime',
        table_name
      );
      IF had_insert THEN
        EXECUTE pg_catalog.format(
          'GRANT INSERT (%s) ON circles_app.%I TO circles_app_runtime%s',
          column_list, table_name, CASE WHEN insert_option THEN ' WITH GRANT OPTION' ELSE '' END
        );
      END IF;
      IF had_update THEN
        EXECUTE pg_catalog.format(
          'GRANT UPDATE (%s) ON circles_app.%I TO circles_app_runtime%s',
          column_list, table_name, CASE WHEN update_option THEN ' WITH GRANT OPTION' ELSE '' END
        );
      END IF;
    END IF;
    IF pg_catalog.has_column_privilege('circles_app_runtime', relation_oid, field_name, 'INSERT')
      OR pg_catalog.has_column_privilege('circles_app_runtime', relation_oid, field_name, 'UPDATE') THEN
      RAISE EXCEPTION 'Product fields refuse effective runtime product write privileges on %', table_name;
    END IF;
  END LOOP;
END
$product_fields$;
COMMIT;
