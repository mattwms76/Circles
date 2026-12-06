import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { isRecord } from "../shared/guards";
import type { ReportThresholdExecutor } from "./report-review-threshold";

// Existing G07 pins from the actual PG17 catalog, not a new readiness cohort.
export const REPORT_REVIEW_THRESHOLD_BODY_SHA256 =
  "33021ef085473581d2ec91bdb9525b63235343f193c4ea5fa6195636767832ca";
export const REPORT_REVIEW_THRESHOLD_DEFINITION_SHA256 =
  "94b0cdd48b661f1b72f1e6649212910e36731e9291cb010b5ba0164f1c9742cd";
const ROLE = "circles_admin_report_threshold_reader";
const FUNCTION = "read_mobile_report_review_threshold_v1";
const MAX = 64;

/** Empty rows certify successful emptiness only for recognized executor envelopes. */
export function reportThresholdRows(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  if (isRecord(result) && Array.isArray(result.rows)) return result.rows;
  throw new Error("Unsupported report threshold result envelope");
}

/**
 * Fresh bounded G07-only catalog/ACL seal on the caller's transaction. This never
 * SELECTs settings, invokes another readiness helper, caches readiness or checks
 * G06 receipts/whole products0063. The caller owns SAVEPOINT error recovery.
 */
export async function readReportReviewThresholdSeal(
  tx: ReportThresholdExecutor,
): Promise<boolean> {
  const role = reportThresholdRows(
    await tx.execute(sql`
      SELECT r.rolcanlogin,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolinherit,r.rolreplication,r.rolbypassrls,
        pg_catalog.has_schema_privilege(r.oid,'circles_admin','USAGE') AS schema_usage,
        pg_catalog.has_schema_privilege(r.oid,'circles_admin','CREATE') AS schema_create,
        pg_catalog.has_table_privilege(r.oid,'circles_admin.settings','SELECT') AS table_select,
        pg_catalog.has_table_privilege(r.oid,'circles_admin.settings','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS table_write,
        pg_catalog.has_column_privilege(r.oid,'circles_admin.settings','singleton','SELECT') AS singleton_select,
        pg_catalog.has_column_privilege(r.oid,'circles_admin.settings','value','SELECT') AS value_select,
        pg_catalog.has_any_column_privilege('circles_app_runtime','circles_admin.settings','SELECT,INSERT,UPDATE,REFERENCES') AS app_columns,
        pg_catalog.has_table_privilege('circles_app_runtime','circles_admin.settings','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS app_table,
        c.relrowsecurity,c.relforcerowsecurity
      FROM pg_catalog.pg_roles r JOIN pg_catalog.pg_class c ON c.oid='circles_admin.settings'::regclass
      WHERE r.rolname=${ROLE} LIMIT 2`),
  );
  const functions = reportThresholdRows(
    await tx.execute(sql`
      SELECT p.proname,pg_catalog.pg_get_function_identity_arguments(p.oid) AS args,
        pg_catalog.pg_get_function_result(p.oid) AS result,p.prosecdef,p.provolatile,p.prokind,p.proconfig,p.prosrc,l.lanname,
        pg_catalog.pg_get_functiondef(p.oid) AS definition,p.proisstrict,p.proleakproof,p.proparallel,p.proretset,p.pronargdefaults,
        pg_catalog.pg_get_userbyid(p.proowner) AS owner,
        pg_catalog.has_function_privilege('circles_app_runtime',p.oid,'EXECUTE') AS app_execute,
        (SELECT count(*)=2 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner)))) AND
        NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
          WHERE a.grantee NOT IN (p.proowner,(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='circles_app_runtime'))
            OR a.grantor<>p.proowner OR a.is_grantable OR a.privilege_type<>'EXECUTE') AS acl_exact
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      JOIN pg_catalog.pg_language l ON l.oid=p.prolang
      WHERE n.nspname='circles_admin' AND p.proname=${FUNCTION} LIMIT 2`),
  );
  const edges = reportThresholdRows(
    await tx.execute(sql`
      SELECT granted.rolname AS role_name,member.rolname AS member_name,m.admin_option,m.inherit_option,m.set_option
      FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles granted ON granted.oid=m.roleid
      JOIN pg_catalog.pg_roles member ON member.oid=m.member
      WHERE granted.rolname=${ROLE} OR member.rolname=${ROLE} LIMIT 64`),
  );
  const owned = reportThresholdRows(
    await tx.execute(sql`
      SELECT n.nspname,p.proname FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
      WHERE r.rolname=${ROLE} LIMIT 2`),
  );
  const grants = reportThresholdRows(
    await tx.execute(sql`
      SELECT n.nspname,c.relname,''::text AS column_name,a.privilege_type,a.is_grantable
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a JOIN pg_catalog.pg_roles r ON r.oid=a.grantee WHERE r.rolname=${ROLE}
      UNION ALL
      SELECT n.nspname,c.relname,col.attname,a.privilege_type,a.is_grantable
      FROM pg_catalog.pg_attribute col JOIN pg_catalog.pg_class c ON c.oid=col.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN LATERAL pg_catalog.aclexplode(col.attacl) a JOIN pg_catalog.pg_roles r ON r.oid=a.grantee WHERE r.rolname=${ROLE} LIMIT 64`),
  );
  const schemas = reportThresholdRows(
    await tx.execute(sql`
      SELECT n.nspname,a.privilege_type,a.is_grantable,pg_catalog.pg_get_userbyid(n.nspowner) AS owner
      FROM pg_catalog.pg_namespace n CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) a
      JOIN pg_catalog.pg_roles r ON r.oid=a.grantee WHERE r.rolname=${ROLE} LIMIT 64`),
  );
  const policies = reportThresholdRows(
    await tx.execute(sql`
      SELECT n.nspname,c.relname,p.polname,p.polcmd,p.polpermissive,
        pg_catalog.pg_get_expr(p.polqual,p.polrelid) AS expression,p.polwithcheck IS NULL AS no_check,
        p.polroles=ARRAY[r.oid] AS role_exact
      FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid=p.polrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_roles r ON r.oid=ANY(p.polroles)
      WHERE r.rolname=${ROLE} LIMIT 64`),
  );
  const r = role[0];
  if (
    role.length !== 1 ||
    !isRecord(r) ||
    [
      "rolcanlogin",
      "rolsuper",
      "rolcreatedb",
      "rolcreaterole",
      "rolinherit",
      "rolreplication",
      "rolbypassrls",
      "schema_create",
      "table_select",
      "table_write",
      "app_columns",
      "app_table",
    ].some((k) => r[k] !== false) ||
    [
      "schema_usage",
      "singleton_select",
      "value_select",
      "relrowsecurity",
      "relforcerowsecurity",
    ].some((k) => r[k] !== true)
  ) {
    return false;
  }
  const f = functions[0];
  if (
    functions.length !== 1 ||
    !isRecord(f) ||
    f.proname !== FUNCTION ||
    f.args !== "" ||
    f.result !== "integer" ||
    f.prosecdef !== true ||
    f.provolatile !== "v" ||
    f.prokind !== "f" ||
    f.lanname !== "plpgsql" ||
    f.owner !== ROLE ||
    f.app_execute !== true ||
    f.acl_exact !== true ||
    !Array.isArray(f.proconfig) ||
    f.proconfig.length !== 1 ||
    f.proisstrict !== false ||
    f.proleakproof !== false ||
    f.proparallel !== "u" ||
    f.proretset !== false ||
    f.pronargdefaults !== 0 ||
    typeof f.definition !== "string" ||
    createHash("sha256").update(f.definition).digest("hex") !==
      REPORT_REVIEW_THRESHOLD_DEFINITION_SHA256 ||
    f.proconfig[0] !== "search_path=pg_catalog, circles_admin" ||
    typeof f.prosrc !== "string" ||
    createHash("sha256").update(f.prosrc).digest("hex") !==
      REPORT_REVIEW_THRESHOLD_BODY_SHA256
  ) {
    return false;
  }
  if (
    edges.length > 1 ||
    edges.some(
      (e) =>
        !isRecord(e) ||
        e.role_name !== ROLE ||
        e.member_name !== "postgres" ||
        e.admin_option !== true ||
        e.inherit_option !== false ||
        e.set_option !== false,
    ) ||
    owned.length !== 1 ||
    !isRecord(owned[0]) ||
    owned[0]?.nspname !== "circles_admin" ||
    owned[0]?.proname !== FUNCTION
  ) {
    return false;
  }
  if (
    grants.length >= MAX ||
    grants.length !== 2 ||
    !["singleton", "value"].every((column) =>
      grants.some(
        (g) =>
          isRecord(g) &&
          g.nspname === "circles_admin" &&
          g.relname === "settings" &&
          g.column_name === column &&
          g.privilege_type === "SELECT" &&
          g.is_grantable === false,
      ),
    )
  ) {
    return false;
  }
  if (
    schemas.length !== 1 ||
    !isRecord(schemas[0]) ||
    schemas[0]?.nspname !== "circles_admin" ||
    schemas[0]?.privilege_type !== "USAGE" ||
    schemas[0]?.is_grantable !== false ||
    schemas[0]?.owner !== "postgres"
  ) {
    return false;
  }
  const p = policies[0];
  if (
    policies.length !== 1 ||
    !isRecord(p) ||
    p.nspname !== "circles_admin" ||
    p.relname !== "settings" ||
    p.polname !== "circles_admin_report_threshold_reader_select" ||
    p.polcmd !== "r" ||
    p.polpermissive !== true ||
    p.expression !== "(singleton = true)" ||
    p.no_check !== true ||
    p.role_exact !== true
  ) {
    return false;
  }
  return true;
}
