#!/usr/bin/env node
/** Offline source generation only. Does not connect, read env files or apply migrations. */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  REQUIRED_APPLICATION_COLUMNS,
  REQUIRED_TABLE_DML,
  REQUIRED_IDENTITY_SEQUENCES,
  APPLICATION_POLICY_VARIANTS,
} from "../shared/database-recovery-contract.mjs";
import { FOUNDATION_READINESS_SQL } from "../shared/database-foundation-contract.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const md5 = (text) => createHash("md5").update(text).digest("hex");
const literal = (value) =>
  value === null ? "NULL::text" : `'${value.replaceAll("'", "''")}'::text`;
const names = (values) =>
  `ARRAY[${values.map((value) => `${literal(value)}::pg_catalog.name`).join(", ")}]`;
export const CAPTURE_BODY_MD5 = "cb79bdc3473cf886fc86d5d6723f9f52";
export const CURRENT_DAILY_HEALTH_PREDECESSOR_REPLAY = Object.freeze([
  "operations/migrations/0013_circles_ops_moderation_health.sql",
  "operations/remediation/db14_integrity_health.sql",
  "operations/remediation/db14_daily_health_extension.sql",
  "operations/remediation/db14_daily_health_policy_names.sql",
  "operations/remediation/db14_current_receipt_contract.sql",
  "operations/remediation/db14_current_receipt_daily_wrapper.sql",
  "operations/migrations/0027_circles_ops_inbox_snapshot_health.sql",
]);
// Physical attnum lineage: 0039 creates takenDownBy/createdAt; 0045 appends
// source; 0060 appends purgeAfter/purgedAt. The Drizzle-oriented recovery
// inventory puts source earlier. No schema is reordered to satisfy that list.
export const CURRENT_DAILY_APPLICATION_COLUMNS = Object.freeze({
  ...REQUIRED_APPLICATION_COLUMNS,
  contentTakedowns: Object.freeze([
    "id",
    "targetType",
    "targetId",
    "reason",
    "takenDownBy",
    "createdAt",
    "source",
    "purgeAfter",
    "purgedAt",
  ]),
});
export function buildCurrentDailyHealth() {
  const capture = readFileSync(
    path.join(root, "tests/fixtures/daily-health-2026-12-03.sql"),
    "utf8",
  );
  const statement = capture.slice(
    capture.indexOf("CREATE OR REPLACE FUNCTION"),
  );
  // pg_get_functiondef ends the dollar quote with a newline, not the executable
  // SQL statement's semicolon. Keep the captured body bytes entirely unchanged.
  const definition = statement.replace(/\$function\$;\n$/, "$function$\n");
  const body = statement.split("AS $function$")[1].split("$function$;")[0];
  if (md5(body) !== CAPTURE_BODY_MD5)
    throw new Error("Historical capture fingerprint drift");
  const changes = [];
  const add = (label, before, after) => {
    if (body.split(before).length !== 2) throw new Error(`Non-unique ${label}`);
    changes.push({ label, before, after });
  };
  const between = (start, end) => {
    const offset = body.indexOf(start);
    if (offset < 0) throw new Error(`Missing ${start}`);
    const stop = body.indexOf(end, offset);
    if (stop < 0) throw new Error(`Missing ${end}`);
    return body.slice(offset, stop);
  };
  for (const [variable, values] of [
    [
      "v_expected_tables",
      Object.keys(CURRENT_DAILY_APPLICATION_COLUMNS).sort(),
    ],
    ["v_identity_tables", Object.keys(REQUIRED_IDENTITY_SEQUENCES).sort()],
  ]) {
    const before = body.match(
      new RegExp(
        `  ${variable} pg_catalog\\.name\\[\\] := ARRAY\\[[\\s\\S]*?\\];`,
      ),
    )?.[0];
    if (!before) throw new Error(`Missing ${variable}`);
    add(
      variable,
      before,
      `  ${variable} pg_catalog.name[] := ${names(values)};`,
    );
  }
  const shapeBefore = between(
    "  WITH expected_shape(table_name, expected_columns) AS (",
    "  ), observed_shape AS (",
  );
  const shapeRows = Object.entries(CURRENT_DAILY_APPLICATION_COLUMNS)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([table, columns]) =>
        `      (${literal(table)}::pg_catalog.name, ${names(columns)})`,
    )
    .join(",\n");
  add(
    "current_ordered_shape",
    shapeBefore,
    `  WITH expected_shape(table_name, expected_columns) AS (\n    VALUES\n${shapeRows}\n`,
  );
  const grantBefore = between(
    "  WITH app_relations AS (",
    "  WITH app_sequences AS (",
  );
  const privilegeStart = grantBefore.indexOf(
    "    AND NOT EXISTS (\n      SELECT 1\n      FROM app_relations\n      WHERE app_relations.relname = ANY (v_runtime_dml_tables)",
  );
  if (privilegeStart < 0) throw new Error("Missing runtime DML anchor");
  const dmlRows = Object.entries(REQUIRED_TABLE_DML)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([table, privileges]) =>
        `        (${literal(table)}, ARRAY[${privileges.map(literal).join(", ")}])`,
    )
    .join(",\n");
  add(
    "exact_runtime_dml",
    grantBefore,
    grantBefore.slice(0, privilegeStart) +
      `    AND NOT EXISTS (\n      WITH expected_dml(table_name, privileges) AS (VALUES\n${dmlRows}\n      )\n      SELECT 1 FROM app_relations r\n      LEFT JOIN expected_dml e ON e.table_name = r.relname\n      CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(privilege)\n      WHERE e.table_name IS NULL\n         OR pg_catalog.has_table_privilege(v_runtime_role_oid, r.oid, p.privilege) IS DISTINCT FROM (p.privilege = ANY(e.privileges))\n    )\n    INTO v_table_privileges_ok;\n\n`,
  );
  const policiesBefore = between(
    "  -- DB-14 reconciles the stale one-policy-per-table rule",
    "  -- Read a fixed marker predicate only.",
  );
  const policyRows = Object.entries(APPLICATION_POLICY_VARIANTS)
    .flatMap(([variant, rows]) =>
      rows.map(
        (row) =>
          `      (${literal(variant)}, ${literal(row.table_name)}, ${literal(row.policy_name)}, ${names([...row.policy_roles].sort())}::text[], ${literal(row.policy_command)}, ${row.policy_permissive}, ${literal(row.using_expression)}, ${literal(row.with_check_expression)})`,
      ),
    )
    .join(",\n");
  add(
    "exact_current_policy_catalog",
    policiesBefore,
    `  -- Complete source-approved current policy set; no policy is installed or normalized here.\n  WITH expected_policies(variant, table_name, policy_name, roles, command, permissive, qualification, with_check) AS (VALUES\n${policyRows}\n  ), observed_policies AS (\n    SELECT r.relname::text AS table_name, p.polname::text AS policy_name,\n      ARRAY(SELECT role.rolname::text FROM pg_catalog.pg_roles role WHERE role.oid = ANY(p.polroles)\n            UNION ALL SELECT 'public' WHERE 0 = ANY(p.polroles) ORDER BY 1) AS roles,\n      p.polcmd::text AS command, p.polpermissive AS permissive,\n      pg_catalog.pg_get_expr(p.polqual, p.polrelid) AS qualification,\n      pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) AS with_check\n    FROM pg_catalog.pg_class r JOIN pg_catalog.pg_policy p ON p.polrelid = r.oid\n    WHERE r.relnamespace = v_app_namespace_oid AND r.relkind IN ('r', 'p')\n  )\n  SELECT v_runtime_role_oid IS NOT NULL AND EXISTS (\n    SELECT 1 FROM (SELECT DISTINCT variant FROM expected_policies) variants\n    WHERE NOT EXISTS (\n      (SELECT table_name, policy_name, roles, command, permissive, qualification, with_check FROM expected_policies e WHERE e.variant = variants.variant\n       EXCEPT ALL SELECT * FROM observed_policies)\n      UNION ALL\n      (SELECT * FROM observed_policies EXCEPT ALL\n       SELECT table_name, policy_name, roles, command, permissive, qualification, with_check FROM expected_policies e WHERE e.variant = variants.variant)\n    )\n  ) INTO v_policies_ok;\n\n`,
  );
  add(
    "accepted_foundation_catalog",
    "  v_healthy := v_shape_ok",
    `  v_checks := v_checks || pg_catalog.jsonb_build_object('accepted_0061_0066_catalog', COALESCE(${FOUNDATION_READINESS_SQL}, false));\n\n  v_healthy := COALESCE((v_checks ->> 'accepted_0061_0066_catalog')::pg_catalog.bool, false)\n    AND v_shape_ok`,
  );
  const afterBody = changes.reduce(
    (value, change) => value.replace(change.before, change.after),
    body,
  );
  const declarations = changes
    .map(
      ({ label, before, after }, index) =>
        `  -- ${label}\n  v_old_${index} constant text := $anchor$${before}$anchor$;\n  v_new_${index} constant text := $anchor$${after}$anchor$;`,
    )
    .join("\n");
  const replacements = (value) =>
    changes.reduce(
      (expression, _, index) =>
        `pg_catalog.replace(${expression}, v_old_${index}, v_new_${index})`,
      value,
    );
  const guards = changes
    .map(
      (_, index) =>
        `     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_${index})) <> 2`,
    )
    .join("\n");
  const sql = `-- PREPARED ONLY. 0067: exact current operational daily-health successor.\n-- Immediate predecessor: actual 3 Dec 2026 capture retained in Git 6416148, not a guessed installer.\n-- Generated offline by scripts/build-current-daily-health.mjs; apply only with explicit owner approval.\n-- 0022 is NOT replayed over the installed surrogate receipt key: that incompatible candidate remains refused.\n-- The exact predecessor's receipt gate retains the original business UNIQUE and admitted surrogate PK.\n-- No role/grant/policy/history/schedule/receipt-row DDL or DML is performed.\nBEGIN;\nSET LOCAL lock_timeout = '2s';\nSET LOCAL statement_timeout = '15s';\nSET LOCAL search_path = pg_catalog;\nSELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles_ops.current-daily-health.0067', 0));\nDO $current_health$\nDECLARE\n  v_oid oid := pg_catalog.to_regprocedure('circles_ops.run_daily_migration_health()');\n  v_before record;\n  v_after record;\n  v_definition text;\n  v_body text;\n${declarations}\nBEGIN\n  IF session_user <> 'postgres' OR current_user <> 'postgres'\n     OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN\n    RAISE EXCEPTION '0067 requires explicit postgres owner approval';\n  END IF;\n  IF v_oid IS NULL OR (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'circles_ops' AND p.proname = 'run_daily_migration_health') <> 1 THEN\n    RAISE EXCEPTION '0067 requires exactly one admitted daily health predecessor';\n  END IF;\n  SELECT p.oid, p.proowner, p.proacl, p.prosecdef, p.proconfig, p.prosrc, pg_catalog.pg_get_functiondef(p.oid) AS definition\n    INTO v_before FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;\n  IF v_before.proowner IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'postgres')\n     OR NOT v_before.prosecdef OR v_before.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]\n     OR v_before.proacl IS DISTINCT FROM ARRAY['postgres=X/postgres']::aclitem[]\n     OR pg_catalog.md5(v_before.prosrc) IS DISTINCT FROM '${md5(body)}'\n     OR pg_catalog.md5(v_before.definition) IS DISTINCT FROM '${md5(definition)}' THEN\n    RAISE EXCEPTION '0067 refuses unknown predecessor definition/security metadata';\n  END IF;\n  IF false\n${guards} THEN\n    RAISE EXCEPTION '0067 source anchors absent or not unique';\n  END IF;\n  v_body := ${replacements("v_before.prosrc")};\n  v_definition := ${replacements("v_before.definition")};\n  IF pg_catalog.md5(v_body) IS DISTINCT FROM '${md5(afterBody)}' THEN\n    RAISE EXCEPTION '0067 generated successor fingerprint drift';\n  END IF;\n  EXECUTE v_definition;\n  SELECT p.oid, p.proowner, p.proacl, p.prosecdef, p.proconfig, p.prosrc, pg_catalog.pg_get_functiondef(p.oid) AS definition\n    INTO v_after FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;\n  IF v_after.oid IS DISTINCT FROM v_before.oid OR v_after.proowner IS DISTINCT FROM v_before.proowner\n     OR v_after.proacl IS DISTINCT FROM v_before.proacl OR v_after.prosecdef IS DISTINCT FROM v_before.prosecdef\n     OR v_after.proconfig IS DISTINCT FROM v_before.proconfig OR v_after.prosrc IS DISTINCT FROM v_body\n     OR v_after.definition IS DISTINCT FROM v_definition THEN\n    RAISE EXCEPTION '0067 successor preservation postflight failed';\n  END IF;\nEND;\n$current_health$;\nCOMMIT;\n`;
  return {
    sql,
    changes,
    body,
    afterBody,
    definition,
    afterDefinition: changes.reduce(
      (value, change) => value.replace(change.before, change.after),
      definition,
    ),
  };
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.slice(2).join(" ") !== "--write")
    throw new Error("Use --write for offline source generation");
  writeFileSync(
    path.join(
      root,
      "operations/migrations/0067_circles_ops_current_health.sql",
    ),
    buildCurrentDailyHealth().sql,
  );
  console.log("Prepared 0067 source only; no database or rollout action.");
}
