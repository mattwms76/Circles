#!/usr/bin/env node
// Refreshes the reviewed current authorization contract from a private security-audit report.
//
// Usage: node scripts/refresh-current-authorization-contract.mjs --report <audit.json> [--fixture-name <name>]
//
// Only the policy and admin-function sections are replaced. The admin table, schema, table-ACL and
// column-ACL sections are kept as they are, so a change there still needs a deliberate edit and
// review. The report must come from `pnpm audit:database` against the live database, and every new
// or changed admin-function body must already be traced to reviewed SQL before the result is
// committed (see docs/database-remediation/README.md, "Refreshing the current contract").
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FIXTURE_PATH = fileURLToPath(
  new URL("./fixtures/current-authorization-contract.json", import.meta.url),
);

const POLICY_KEYS = [
  "command",
  "permissive",
  "policy_name",
  "roles",
  "schema_name",
  "table_name",
  "using_qualification",
  "with_check_qualification",
];

const FUNCTION_KEYS = [
  "admin_runtime_execute",
  "anon_execute",
  "app_runtime_execute",
  "authenticated_execute",
  "body_definition_md5",
  "direct_acl",
  "function_name",
  "native_executor_execute",
  "owner",
  "runtime_execute",
  "search_path",
  "security_definer",
];

const ACL_KEYS = ["grantee", "is_grantable", "privilege_type"];

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function pick(row, keys, label) {
  const projected = {};
  for (const key of keys) {
    if (!(key in row)) throw new Error(`${label} is missing ${key}`);
    projected[key] = row[key];
  }
  return projected;
}

export function projectPolicies(appPolicies, adminPolicies) {
  if (!Array.isArray(appPolicies) || !Array.isArray(adminPolicies))
    throw new Error("The report has no policy evidence");
  const rows = [
    // The app catalog query also returns admin-schema rows; take those from the admin query only.
    ...appPolicies
      .filter((row) => (row.schema_name ?? "circles_app") === "circles_app")
      .map((row) => ({ schema_name: "circles_app", ...row })),
    ...adminPolicies.map((row) => ({ schema_name: "circles_admin", ...row })),
  ].map((row) => {
    const projected = pick(row, POLICY_KEYS, "A policy row");
    projected.roles = [...projected.roles].sort(compare);
    return projected;
  });
  return rows.sort(
    (left, right) =>
      compare(left.schema_name, right.schema_name) ||
      compare(left.table_name, right.table_name) ||
      compare(left.policy_name, right.policy_name),
  );
}

export function projectAdminFunctions(functions) {
  if (!Array.isArray(functions) || functions.length === 0)
    throw new Error("The report has no admin-function evidence");
  return functions
    .map((row) => {
      const projected = pick(row, FUNCTION_KEYS, "An admin-function row");
      projected.direct_acl = projected.direct_acl
        .map((acl) => pick(acl, ACL_KEYS, "An admin-function ACL row"))
        .sort(
          (left, right) =>
            compare(left.grantee, right.grantee) ||
            compare(left.privilege_type, right.privilege_type),
        );
      projected.search_path = [...projected.search_path];
      return projected;
    })
    .sort((left, right) => compare(left.function_name, right.function_name));
}

export function refreshContract(fixture, report, capturedAt) {
  const evidence = report?.evidence;
  if (!evidence || report.audit_name === undefined)
    throw new Error("Not a security-audit report");
  const refreshed = {
    ...fixture,
    admin_functions: projectAdminFunctions(evidence.admin_functions),
    captured_at_utc: capturedAt,
    policies: projectPolicies(evidence.policies, evidence.admin_policies),
  };
  delete refreshed.source_schema_sha256;
  const digest = createHash("sha256")
    .update(JSON.stringify(sortedKeys(refreshed)))
    .digest("hex");
  return sortedKeys({ ...refreshed, source_schema_sha256: digest });
}

function sortedKeys(value) {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort(compare)
        .map((key) => [key, sortedKeys(value[key])]),
    );
  return value;
}

function main(argv) {
  const reportIndex = argv.indexOf("--report");
  if (reportIndex < 0 || !argv[reportIndex + 1])
    throw new Error("Pass --report <audit.json>");
  const report = JSON.parse(readFileSync(argv[reportIndex + 1], "utf8"));
  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));
  const capturedAt = report.executed_at_utc ?? new Date().toISOString();
  const refreshed = refreshContract(fixture, report, capturedAt);
  writeFileSync(FIXTURE_PATH, `${JSON.stringify(refreshed, null, 2)}\n`);
  process.stdout.write(
    `Refreshed ${refreshed.policies.length} policies and ${refreshed.admin_functions.length} admin functions.\n`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
