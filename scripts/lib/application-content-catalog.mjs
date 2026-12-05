import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { FOUNDATION_READINESS_SQL } from "../../shared/database-foundation-contract.mjs";
import { MANDATORY_COLUMNS_READINESS_SQL } from "../../shared/database-mandatory-contract.mjs";

export const CONTENT_SCHEMAS = Object.freeze([
  "circles_app",
  "circles_auth",
  "circles_identity",
  "circles_publish",
  "circles_media",
  "circles_stories",
  "circles_ops",
  "circles_retention",
  "circles_admin",
]);
export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");
export const quoted = (value) => {
  if (typeof value !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value))
    throw new Error("content_identifier_unsupported");
  return `"${value}"`;
};
export const relationSql = (relation) =>
  relation.split(".").map(quoted).join(".");
const LIMIT = 10000;
const query = async (client, text, values = [CONTENT_SCHEMAS]) => {
  const result = await client.query({ text, values });
  if (result.rows.length >= LIMIT) throw new Error("content_catalog_limit");
  return result.rows;
};

/** Exact definitions/ACLs/owners, not a shape/count substitute. Never reparses schema SQL.
 * Catalog OIDs are deliberately resolved to names; no expression/definition is normalized.
 */
export async function readContentCatalog(client) {
  const outside = await query(
    client,
    `SELECT n.nspname AS schema,c.relname AS relation FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%' AND NOT n.nspname=ANY($1) AND c.relkind IN ('r','p','v','m','f','S') ORDER BY 1,2 LIMIT ${LIMIT}`,
  );
  if (outside.length) throw new Error("content_undeclared_namespace");
  const catalog = {};
  catalog.schemas = await query(
    client,
    `SELECT nspname AS name,pg_get_userbyid(nspowner) AS owner,nspacl::text AS acl FROM pg_namespace WHERE nspname=ANY($1) ORDER BY 1 LIMIT ${LIMIT}`,
  );
  catalog.roles = await query(
    client,
    `SELECT rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls,rolconnlimit,rolconfig FROM pg_roles WHERE rolname IN ('postgres','anon','authenticated','service_role') OR rolname LIKE 'circles\\_%' ESCAPE '\\' ORDER BY 1 LIMIT ${LIMIT}`,
    [],
  );
  catalog.memberships = await query(
    client,
    `SELECT pg_get_userbyid(roleid) AS role,pg_get_userbyid(member) AS member,pg_get_userbyid(grantor) AS grantor,admin_option FROM pg_auth_members WHERE pg_get_userbyid(roleid) LIKE 'circles\\_%' ESCAPE '\\' ORDER BY 1,2,3 LIMIT ${LIMIT}`,
    [],
  );
  catalog.relations = await query(
    client,
    `SELECT n.nspname AS schema,c.relname AS name,c.relkind AS kind,pg_get_userbyid(c.relowner) AS owner,c.relacl::text AS acl,c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,c.relreplident AS replica_identity,c.relpersistence AS persistence,c.reloptions FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1) AND c.relkind IN ('r','p','v','m','f','S') ORDER BY 1,2 LIMIT ${LIMIT}`,
  );
  catalog.columns = await query(
    client,
    `SELECT n.nspname AS schema,c.relname AS relation,a.attname AS name,a.attnum AS ordinal,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS not_null,a.attidentity AS identity,a.attgenerated AS generated,a.attacl::text AS acl,pg_get_expr(d.adbin,d.adrelid) AS default_value,co.collname AS collation FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum LEFT JOIN pg_collation co ON co.oid=a.attcollation WHERE n.nspname=ANY($1) AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped ORDER BY 1,2,4 LIMIT ${LIMIT}`,
  );
  catalog.constraints = await query(
    client,
    `SELECT n.nspname AS schema,c.relname AS relation,k.conname AS name,k.contype AS type,k.convalidated AS validated,k.condeferrable AS deferrable,k.condeferred AS deferred,pg_get_constraintdef(k.oid) AS definition,k.confmatchtype AS match_type,rn.nspname AS referenced_schema,rc.relname AS referenced_relation,ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY z(num,ord) JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=z.num ORDER BY z.ord) AS columns,ARRAY(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY z(num,ord) JOIN pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=z.num ORDER BY z.ord) AS referenced_columns FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_class rc ON rc.oid=k.confrelid LEFT JOIN pg_namespace rn ON rn.oid=rc.relnamespace WHERE n.nspname=ANY($1) ORDER BY 1,2,3 LIMIT ${LIMIT}`,
  );
  catalog.indexes = await query(
    client,
    `SELECT n.nspname AS schema,c.relname AS relation,ic.relname AS name,pg_get_indexdef(i.indexrelid) AS definition,i.indisvalid AS valid,i.indisready AS ready,i.indisreplident AS replica_identity FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_class ic ON ic.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1) ORDER BY 1,2,3 LIMIT ${LIMIT}`,
  );
  catalog.policies = await query(
    client,
    `SELECT n.nspname AS schema,c.relname AS relation,p.polname AS name,p.polcmd AS command,p.polpermissive AS permissive,ARRAY(SELECT r.rolname::text FROM pg_roles r WHERE r.oid=ANY(p.polroles) UNION ALL SELECT 'public' WHERE 0=ANY(p.polroles) ORDER BY 1) AS roles,pg_get_expr(p.polqual,p.polrelid) AS using_expression,pg_get_expr(p.polwithcheck,p.polrelid) AS with_check_expression FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1) ORDER BY 1,2,3 LIMIT ${LIMIT}`,
  );
  catalog.triggers = await query(
    client,
    `SELECT n.nspname AS schema,c.relname AS relation,t.tgname AS name,t.tgenabled AS enabled,t.tgisinternal AS internal,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1) ORDER BY 1,2,3 LIMIT ${LIMIT}`,
  );
  catalog.routines = await query(
    client,
    `SELECT n.nspname AS schema,p.proname AS name,pg_get_function_identity_arguments(p.oid) AS arguments,pg_get_userbyid(p.proowner) AS owner,p.proacl::text AS acl,p.proconfig AS config,l.lanname AS language,p.prosecdef AS security_definer,p.provolatile AS volatility,p.proparallel AS parallel,p.proisstrict AS strict,p.proleakproof AS leakproof,p.prokind AS kind,pg_get_function_result(p.oid) AS result,pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang WHERE n.nspname=ANY($1) AND p.prokind<>'a' ORDER BY 1,2,3 LIMIT ${LIMIT}`,
  );
  catalog.sequences = await query(
    client,
    `SELECT n.nspname AS schema,c.relname AS name,pg_get_userbyid(c.relowner) AS owner,c.relacl::text AS acl,format_type(s.seqtypid,NULL) AS type,s.seqstart::text AS start,s.seqincrement::text AS increment,s.seqmin::text AS min,s.seqmax::text AS max,s.seqcache::text AS cache,s.seqcycle AS cycle,tn.nspname AS owned_schema,tc.relname AS owned_relation,a.attname AS owned_column,d.deptype AS dependency FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_depend d ON d.objid=c.oid AND d.classid='pg_class'::regclass AND d.refclassid='pg_class'::regclass AND d.deptype IN ('a','i') LEFT JOIN pg_class tc ON tc.oid=d.refobjid LEFT JOIN pg_namespace tn ON tn.oid=tc.relnamespace LEFT JOIN pg_attribute a ON a.attrelid=tc.oid AND a.attnum=d.refobjsubid WHERE n.nspname=ANY($1) ORDER BY 1,2 LIMIT ${LIMIT}`,
  );
  catalog.enums = await query(
    client,
    `SELECT n.nspname AS schema,t.typname AS name,e.enumlabel AS label,e.enumsortorder AS ordinal FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=ANY($1) ORDER BY 1,2,4 LIMIT ${LIMIT}`,
  );
  catalog.types = await query(
    client,
    `SELECT n.nspname AS schema,t.typname AS name,t.typtype AS kind,pg_get_userbyid(t.typowner) AS owner,t.typacl::text AS acl,format_type(t.typbasetype,t.typtypmod) AS base,t.typnotnull AS not_null,t.typdefault AS default_value FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=ANY($1) AND t.typtype IN ('e','d') ORDER BY 1,2 LIMIT ${LIMIT}`,
  );
  catalog.defaults = await query(
    client,
    `SELECT pg_get_userbyid(d.defaclrole) AS owner,n.nspname AS schema,d.defaclobjtype AS kind,d.defaclacl::text AS acl FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname=ANY($1) ORDER BY 1,2,3 LIMIT ${LIMIT}`,
  );
  const ready = (
    await client.query(
      `SELECT ${FOUNDATION_READINESS_SQL} AS foundation,${MANDATORY_COLUMNS_READINESS_SQL} AS mandatory LIMIT 1`,
    )
  ).rows[0];
  if (!ready.foundation || !ready.mandatory)
    throw new Error("content_accepted_catalog_required");
  if (catalog.relations.some((r) => !["r", "S"].includes(r.kind)))
    throw new Error("content_relation_kind_unsupported");
  if (catalog.columns.some((c) => c.generated))
    throw new Error("content_generated_column_unsupported");
  if (catalog.types.some((t) => t.kind !== "e"))
    throw new Error("content_domain_type_unsupported");
  if (catalog.triggers.some((t) => t.enabled !== "O"))
    throw new Error("content_trigger_mode_unsupported");
  return catalog;
}

/** Restore history without firing publication/cleanup triggers. CHECK/NOT NULL/UNIQUE remain
 * enforced. Every FK is checked explicitly before and after import, including NOT VALID FKs.
 * No trigger definition or enabled mode is changed. Only a tool-owned, unexposed transaction
 * may use replica mode; catalog and exact all-row equality must pass before its commit.
 */
export async function assertForeignKeys(client, catalog) {
  for (const fk of catalog.constraints.filter((c) => c.type === "f")) {
    if (
      !["s", "f"].includes(fk.match_type) ||
      !fk.columns.length ||
      fk.columns.length !== fk.referenced_columns.length
    )
      throw new Error("content_foreign_key_unsupported");
    const names = fk.columns.map((c) => `s.${quoted(c)}`);
    const allPresent = names.map((c) => `${c} IS NOT NULL`).join(" AND ");
    const somePresent = names.map((c) => `${c} IS NOT NULL`).join(" OR ");
    const mixed =
      fk.match_type === "f"
        ? `((${somePresent}) AND NOT (${allPresent})) OR `
        : "";
    const matches = names
      .map((c, i) => `${c}=r.${quoted(fk.referenced_columns[i])}`)
      .join(" AND ");
    const sql = `SELECT 1 AS invalid FROM ${relationSql(`${fk.schema}.${fk.relation}`)} s WHERE ${mixed}((${allPresent}) AND NOT EXISTS (SELECT 1 FROM ${relationSql(`${fk.referenced_schema}.${fk.referenced_relation}`)} r WHERE ${matches} LIMIT 1)) LIMIT 1`;
    if ((await client.query(sql)).rows.length)
      throw new Error("content_foreign_key_integrity_failed");
  }
}

export async function readRelationRows(client, catalog, relation, budget) {
  const [schema, name] = relation.split(".");
  const columns = catalog.columns
    .filter((c) => c.schema === schema && c.relation === name)
    .map((c) => c.name);
  const primary = catalog.constraints.find(
    (c) => c.schema === schema && c.relation === name && c.type === "p",
  );
  if (!columns.length) throw new Error("content_columns_required");
  // Actual circleInviteAcceptances has UNIQUE, not a PK. Do not fabricate a new key.
  // Whole-tuple text sorting preserves duplicate multiplicity where no PK is declared.
  const order = primary
    ? primary.columns.map(quoted).join(",")
    : 'row_to_json(t)::text COLLATE "C"';
  const rows = [];
  for (let offset = 0; ; offset += 250) {
    const page = (
      await client.query({
        text: `SELECT row_to_json(t)::text AS row FROM (SELECT ${columns.map(quoted).join(",")} FROM ${relationSql(relation)}) t ORDER BY ${order} LIMIT 250 OFFSET $1`,
        values: [offset],
      })
    ).rows.map((r) => r.row);
    for (const row of page) {
      budget.rows++;
      budget.bytes += Buffer.byteLength(row);
      if (budget.rows > 100000 || budget.bytes > 48 * 1024 * 1024)
        throw new Error("content_snapshot_limit");
    }
    rows.push(...page);
    if (page.length < 250)
      return { relation, columns, rows, sha256: sha256(JSON.stringify(rows)) };
  }
}
