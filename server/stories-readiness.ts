import { sql } from "drizzle-orm";
import { getDb, type CirclesDatabase, type CirclesTransaction } from "./db";
import type { StoriesStatus } from "../shared/stories";

/**
 * The sole admitted catalog contract is the parent-owned 0033 migration plus the
 * content-space column from drizzle/0005_content_space.sql, not live-row sampling.
 *
 * The stories media check is admitted in either the historical /manus-storage/ form or the
 * current /media/ form, because the prefix rewrite is a separate owner-approved migration
 * (0047): a database between the two is a valid deployed state, not drift.
 * The MAINTAIN privilege only exists from PostgreSQL 17; older servers are treated as not holding it.
 */
export const STORIES_READINESS_SQL = `
WITH runtime AS (
  SELECT oid, rolcanlogin, rolinherit, rolsuper, rolbypassrls
  FROM pg_catalog.pg_roles WHERE rolname = 'circles_app_runtime'
), ns AS (
  SELECT oid, nspowner, nspacl FROM pg_catalog.pg_namespace WHERE nspname = 'circles_stories'
), relations AS (
  SELECT r.oid, r.relname, r.relowner, r.relacl, r.relrowsecurity, r.relforcerowsecurity
  FROM pg_catalog.pg_class r JOIN ns ON ns.oid = r.relnamespace
  WHERE r.relkind = 'r'
), expected_columns(tbl, col, ordinal, typ, required, identity_kind, default_expr, can_insert, can_update) AS (
  VALUES
  ('stories','id',1,'integer',true,'a',NULL::text,false,false),
  ('stories','authorId',2,'integer',true,'',NULL::text,true,false),
  ('stories','circleId',3,'integer',false,'',NULL::text,true,false),
  ('stories','operationId',4,'character varying(96)',true,'',NULL::text,true,false),
  ('stories','payloadHash',5,'character varying(64)',true,'',NULL::text,true,false),
  ('stories','text',6,'text',true,'',NULL::text,true,false),
  ('stories','media',7,'character varying(2048)',false,'',NULL::text,true,false),
  ('stories','mediaType',8,'character varying(8)',true,'',NULL::text,true,false),
  ('stories','createdAt',9,'timestamp with time zone',true,'','statement_timestamp()',false,false),
  ('stories','expiresAt',10,'timestamp with time zone',true,'','(statement_timestamp() + ''24:00:00''::interval)',false,false),
  ('stories','deletedAt',11,'timestamp with time zone',false,'',NULL::text,false,true),
  ('stories','space',12,'character varying(8)',false,'',NULL::text,true,false),
  ('story_views','storyId',1,'integer',true,'',NULL::text,true,false),
  ('story_views','viewerId',2,'integer',true,'',NULL::text,true,false),
  ('story_views','watchedAt',3,'timestamp with time zone',true,'','statement_timestamp()',false,false)
), expected_constraints(tbl, name, kind, keys, refrel, refkeys, expr) AS (
  VALUES
  ('stories','stories_pkey','p',ARRAY[1]::smallint[],NULL::oid,NULL::smallint[],NULL::text),
  ('stories','stories_author_id_fkey','f',ARRAY[2]::smallint[],pg_catalog.to_regclass('circles_app.users'),ARRAY[1]::smallint[],NULL::text),
  ('stories','stories_circle_id_fkey','f',ARRAY[3]::smallint[],pg_catalog.to_regclass('circles_app.circles'),ARRAY[1]::smallint[],NULL::text),
  ('stories','stories_author_operation_unique','u',ARRAY[2,4]::smallint[],NULL::oid,NULL::smallint[],NULL::text),
  ('stories','stories_operation_id_check','c',NULL::smallint[],NULL::oid,NULL::smallint[],'(("operationId")::text ~ ''^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$''::text)'),
  ('stories','stories_payload_hash_check','c',NULL::smallint[],NULL::oid,NULL::smallint[],'(("payloadHash")::text ~ ''^[0-9a-f]{64}$''::text)'),
  ('stories','stories_expiry_check','c',NULL::smallint[],NULL::oid,NULL::smallint[],'("expiresAt" = ("createdAt" + ''24:00:00''::interval))'),
  ('stories','stories_text_check','c',NULL::smallint[],NULL::oid,NULL::smallint[],'(char_length(text) <= 2000)'),
  ('stories','stories_content_check','c',NULL::smallint[],NULL::oid,NULL::smallint[],'(((("mediaType")::text = ''text''::text) AND (media IS NULL) AND (btrim(text) <> ''''::text)) OR ((("mediaType")::text = ANY ((ARRAY[''photo''::character varying, ''video''::character varying])::text[])) AND (media IS NOT NULL)))'),
  ('stories','stories_space_check','c',NULL::smallint[],NULL::oid,NULL::smallint[],'((space IS NULL) OR ((space)::text = ANY ((ARRAY[''teen''::character varying, ''adult''::character varying])::text[])))'),
  ('story_views','story_views_pkey','p',ARRAY[1,2]::smallint[],NULL::oid,NULL::smallint[],NULL::text),
  ('story_views','story_views_story_id_fkey','f',ARRAY[1]::smallint[],pg_catalog.to_regclass('circles_stories.stories'),ARRAY[1]::smallint[],NULL::text),
  ('story_views','story_views_viewer_id_fkey','f',ARRAY[2]::smallint[],pg_catalog.to_regclass('circles_app.users'),ARRAY[1]::smallint[],NULL::text)
), expected_indexes(tbl, name, keys, options, unique_idx, primary_idx, predicate) AS (
  VALUES
  ('stories','stories_pkey','1','0',true,true,NULL::text),
  ('stories','stories_author_operation_unique','2 4','0 0',true,false,NULL::text),
  ('stories','stories_author_created_idx','2 9 1','0 3 3',false,false,NULL::text),
  ('stories','stories_expires_idx','10 2','0 0',false,false,NULL::text),
  ('stories','stories_media_idx','7','0',false,false,'(media IS NOT NULL)'),
  ('stories','stories_circle_idx','3','0',false,false,'("circleId" IS NOT NULL)'),
  ('story_views','story_views_pkey','1 2','0 0',true,true,NULL::text),
  ('story_views','story_views_viewer_idx','2 1','0 0',false,false,NULL::text)
), expected_policies(tbl, name, cmd, qual, checked) AS (
  VALUES
  ('stories','stories_runtime_select','r','true',NULL::text),
  ('stories','stories_runtime_insert','a',NULL::text,'true'),
  ('stories','stories_runtime_update','w','true','true'),
  ('story_views','story_views_runtime_select','r','true',NULL::text),
  ('story_views','story_views_runtime_insert','a',NULL::text,'true')
), sequence_catalog AS (
  SELECT s.oid, s.relowner, s.relacl
  FROM pg_catalog.pg_class s JOIN ns ON ns.oid = s.relnamespace
  JOIN pg_catalog.pg_depend d ON d.classid = 'pg_catalog.pg_class'::regclass
    AND d.objid = s.oid AND d.objsubid = 0 AND d.refclassid = 'pg_catalog.pg_class'::regclass
    AND d.refobjid = (SELECT oid FROM relations WHERE relname = 'stories')
    AND d.refobjsubid = 1 AND d.deptype = 'i'
  WHERE s.relname = 'stories_id_seq' AND s.relkind = 'S'
)
SELECT COALESCE((
  current_user = 'circles_app_runtime'
  AND (SELECT count(*) FROM runtime) = 1
  AND (SELECT NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolbypassrls FROM runtime)
  AND (SELECT count(*) FROM ns) = 1
  AND (SELECT nspowner FROM ns) = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
  AND pg_catalog.has_schema_privilege((SELECT oid FROM runtime), (SELECT oid FROM ns), 'USAGE')
  AND NOT pg_catalog.has_schema_privilege((SELECT oid FROM runtime), (SELECT oid FROM ns), 'CREATE')
  AND NOT EXISTS (
    SELECT 1 FROM ns CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(ns.nspacl, pg_catalog.acldefault('n',ns.nspowner))) a
    WHERE a.is_grantable OR a.grantee NOT IN (ns.nspowner,(SELECT oid FROM runtime))
      OR (a.grantee = (SELECT oid FROM runtime) AND a.privilege_type <> 'USAGE')
  )
  AND (SELECT count(*) FROM relations) = 2
  AND NOT EXISTS (SELECT 1 FROM relations WHERE relname NOT IN ('stories','story_views')
    OR NOT relrowsecurity OR NOT relforcerowsecurity
    OR relowner <> (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'postgres'))
  AND (SELECT count(*) FROM pg_catalog.pg_attribute a JOIN relations r ON a.attrelid=r.oid
    WHERE a.attnum>0 AND NOT a.attisdropped) = 15
  AND NOT EXISTS (
    SELECT 1 FROM expected_columns e
    LEFT JOIN relations r ON r.relname=e.tbl
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid=r.oid AND a.attname=e.col AND a.attnum=e.ordinal AND NOT a.attisdropped
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE a.attnum IS NULL OR a.attnotnull IS DISTINCT FROM e.required
      OR a.attidentity::text <> e.identity_kind OR a.attgenerated <> ''
      OR pg_catalog.format_type(a.atttypid,a.atttypmod) <> e.typ
      OR pg_catalog.pg_get_expr(d.adbin,d.adrelid) IS DISTINCT FROM e.default_expr
      OR NOT pg_catalog.has_column_privilege((SELECT oid FROM runtime),r.oid,a.attnum,'SELECT')
      OR pg_catalog.has_column_privilege((SELECT oid FROM runtime),r.oid,a.attnum,'INSERT') IS DISTINCT FROM e.can_insert
      OR pg_catalog.has_column_privilege((SELECT oid FROM runtime),r.oid,a.attnum,'UPDATE') IS DISTINCT FROM e.can_update
      OR pg_catalog.has_column_privilege((SELECT oid FROM runtime),r.oid,a.attnum,'REFERENCES')
      OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(CASE WHEN pg_catalog.cardinality(a.attacl) > 0 THEN a.attacl ELSE NULL::aclitem[] END) acl
        WHERE acl.is_grantable OR acl.grantee <> (SELECT oid FROM runtime)
          OR acl.privilege_type NOT IN ('INSERT','UPDATE'))
  )
  AND EXISTS (
    -- The media check is admitted in either shape. 0033 creates it and the prefix
    -- rewrite is a separate owner-approved migration (0047), so a database with 0033
    -- applied and 0047 pending is a legitimate deployed state, not drift. Treating it
    -- as drift made readiness false, which turned the fail-closed branch in
    -- server/story-media-references.ts into a throw inside every media authorization
    -- and every deletion of a post holding managed media.
    SELECT 1 FROM relations r
    JOIN pg_catalog.pg_constraint c ON c.conrelid = r.oid AND c.conname = 'stories_media_check' AND c.contype = 'c'
    WHERE c.convalidated AND NOT c.condeferrable AND NOT c.condeferred
      AND pg_catalog.pg_get_expr(c.conbin,c.conrelid) IN (
        '((media IS NULL) OR ((media)::text ~ ''^/media/social-encrypted/[1-9][0-9]*/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(jpg|png|webp|mp4)\\.enc$''::text))',
        '((media IS NULL) OR ((media)::text ~ ''^/manus-storage/social-encrypted/[1-9][0-9]*/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(jpg|png|webp|mp4)\\.enc$''::text))'
      )
  )
  AND NOT EXISTS (
    SELECT 1 FROM relations r
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(r.relacl,pg_catalog.acldefault('r',r.relowner))) acl
    WHERE acl.is_grantable OR acl.grantee NOT IN (r.relowner,(SELECT oid FROM runtime))
      OR (acl.grantee = (SELECT oid FROM runtime) AND acl.privilege_type <> 'SELECT')
  )
  AND NOT EXISTS (SELECT 1 FROM relations r CROSS JOIN (VALUES('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) p(priv)
    WHERE CASE WHEN p.priv = 'MAINTAIN' AND pg_catalog.current_setting('server_version_num')::pg_catalog.int4 < 170000 THEN false ELSE pg_catalog.has_table_privilege((SELECT oid FROM runtime), r.oid, p.priv) END)
  AND (SELECT count(*) FROM pg_catalog.pg_constraint c JOIN relations r ON c.conrelid=r.oid) = 14
  AND NOT EXISTS (
    SELECT 1 FROM expected_constraints e LEFT JOIN relations r ON r.relname=e.tbl
    LEFT JOIN pg_catalog.pg_constraint c ON c.conrelid=r.oid AND c.conname=e.name AND c.contype::text=e.kind
    WHERE c.oid IS NULL OR NOT c.convalidated OR c.condeferrable OR c.condeferred
      OR (e.keys IS NOT NULL AND c.conkey IS DISTINCT FROM e.keys)
      OR (e.refrel IS NOT NULL AND (c.confrelid <> e.refrel OR c.confkey IS DISTINCT FROM e.refkeys OR c.confdeltype <> 'c' OR c.confupdtype <> 'a'))
      OR (e.expr IS NOT NULL AND pg_catalog.pg_get_expr(c.conbin,c.conrelid) IS DISTINCT FROM e.expr)
  )
  AND (SELECT count(*) FROM pg_catalog.pg_index i JOIN relations r ON i.indrelid=r.oid) = 8
  AND NOT EXISTS (
    SELECT 1 FROM expected_indexes e LEFT JOIN relations r ON r.relname=e.tbl
    LEFT JOIN pg_catalog.pg_class ir ON ir.relnamespace=(SELECT oid FROM ns) AND ir.relname=e.name AND ir.relkind='i'
    LEFT JOIN pg_catalog.pg_index i ON i.indexrelid=ir.oid AND i.indrelid=r.oid
    LEFT JOIN pg_catalog.pg_am am ON am.oid=ir.relam
    WHERE i.indexrelid IS NULL OR NOT i.indisvalid OR NOT i.indisready OR NOT i.indislive
      OR i.indisunique IS DISTINCT FROM e.unique_idx OR i.indisprimary IS DISTINCT FROM e.primary_idx
      OR i.indkey::text <> e.keys OR i.indoption::text <> e.options
      OR i.indnatts <> i.indnkeyatts OR i.indexprs IS NOT NULL OR am.amname <> 'btree'
      OR pg_catalog.pg_get_expr(i.indpred,i.indrelid) IS DISTINCT FROM e.predicate
  )
  AND (SELECT count(*) FROM pg_catalog.pg_policy p JOIN relations r ON p.polrelid=r.oid) = 5
  AND NOT EXISTS (
    SELECT 1 FROM expected_policies e LEFT JOIN relations r ON r.relname=e.tbl
    LEFT JOIN pg_catalog.pg_policy p ON p.polrelid=r.oid AND p.polname=e.name
    WHERE p.oid IS NULL OR NOT p.polpermissive OR p.polcmd::text <> e.cmd
      OR p.polroles IS DISTINCT FROM ARRAY[(SELECT oid FROM runtime)]::oid[]
      OR pg_catalog.pg_get_expr(p.polqual,p.polrelid) IS DISTINCT FROM e.qual
      OR pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid) IS DISTINCT FROM e.checked
  )
  AND (SELECT count(*) FROM sequence_catalog) = 1
  AND (SELECT relowner FROM sequence_catalog) = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname='postgres')
  AND pg_catalog.has_sequence_privilege((SELECT oid FROM runtime),(SELECT oid FROM sequence_catalog),'USAGE')
  AND NOT pg_catalog.has_sequence_privilege((SELECT oid FROM runtime),(SELECT oid FROM sequence_catalog),'SELECT')
  AND NOT pg_catalog.has_sequence_privilege((SELECT oid FROM runtime),(SELECT oid FROM sequence_catalog),'UPDATE')
  AND NOT EXISTS (SELECT 1 FROM sequence_catalog s CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(s.relacl,pg_catalog.acldefault('S',s.relowner))) acl
    WHERE acl.is_grantable OR acl.grantee NOT IN (s.relowner,(SELECT oid FROM runtime))
      OR (acl.grantee=(SELECT oid FROM runtime) AND acl.privilege_type <> 'USAGE'))
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t JOIN relations r ON t.tgrelid=r.oid WHERE NOT t.tgisinternal)
),false) AS ready
LIMIT 1
`;

/** No negative cache: a later approved migration immediately enables the optional feature.
 * Catalog references resolve absent schemas to null without issuing a failing relation query.
 * Errors propagate to the transaction owner rather than being swallowed in a poisoned tx.
 */
export async function isStoriesReady(
  database: CirclesDatabase | CirclesTransaction,
): Promise<boolean> {
  const result = await database.execute(sql.raw(STORIES_READINESS_SQL));
  return result.rows[0]?.ready === true;
}
export async function getStoriesStatus(): Promise<StoriesStatus> {
  try {
    const db = await getDb();
    return { ready: db ? await isStoriesReady(db) : false };
  } catch {
    return { ready: false };
  }
}
