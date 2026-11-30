#!/usr/bin/env node
// Blocks a release whose API needs schema objects that the target database does not have yet.
//
// Input is a catalog export made by the operator with a read-only query, for example:
//   select table_schema, table_name, column_name
//   from information_schema.columns
//   where table_schema like 'circles%'
// saved as a JSON array of {"table_schema","table_name","column_name"} objects.
//
// Exit codes: 0 ready, 1 blocked (a required column is missing), 2 prerequisites (no or unreadable
// catalog export). Nothing here connects to a database.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const EXIT_CODES = Object.freeze({
  ready: 0,
  blocked: 1,
  prerequisites: 2,
});

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const DEFAULT_REQUIREMENTS = path.join(
  repoRoot,
  "deployment",
  "schema-requirements.json",
);

function key(schema, table, column) {
  return `${schema}.${table}.${column}`;
}

export function evaluateSchemaReadiness(requirementsDocument, catalogRows) {
  const present = new Set(
    catalogRows.map((row) =>
      key(row.table_schema, row.table_name, row.column_name),
    ),
  );
  const results = requirementsDocument.requirements.map((requirement) => {
    const missing = requirement.columns
      .filter(
        (column) =>
          !present.has(key(column.schema, column.table, column.column)),
      )
      .map((column) => key(column.schema, column.table, column.column));
    return {
      id: requirement.id,
      migration: requirement.migration,
      ready: missing.length === 0,
      missing,
    };
  });
  return {
    ready: results.every((result) => result.ready),
    results,
  };
}

function parseCatalog(text) {
  const rows = JSON.parse(text);
  if (!Array.isArray(rows))
    throw new Error("catalog export must be a JSON array");
  for (const row of rows) {
    if (
      typeof row !== "object" ||
      row === null ||
      typeof row.table_schema !== "string" ||
      typeof row.table_name !== "string" ||
      typeof row.column_name !== "string"
    ) {
      throw new Error(
        "each catalog row needs table_schema, table_name and column_name",
      );
    }
  }
  return rows;
}

function main(argv) {
  const catalogIndex = argv.indexOf("--catalog");
  const requirementsIndex = argv.indexOf("--requirements");
  const catalogFile = catalogIndex >= 0 ? argv[catalogIndex + 1] : undefined;
  const requirementsFile =
    requirementsIndex >= 0 ? argv[requirementsIndex + 1] : DEFAULT_REQUIREMENTS;
  if (!catalogFile) {
    console.error(
      "Usage: check-schema-readiness.mjs --catalog <export.json> [--requirements <file>]",
    );
    return EXIT_CODES.prerequisites;
  }
  let requirements;
  let catalog;
  try {
    requirements = JSON.parse(fs.readFileSync(requirementsFile, "utf8"));
    catalog = parseCatalog(fs.readFileSync(catalogFile, "utf8"));
  } catch (error) {
    console.error(`Schema readiness prerequisites failed: ${error.message}`);
    return EXIT_CODES.prerequisites;
  }
  const report = evaluateSchemaReadiness(requirements, catalog);
  for (const result of report.results) {
    if (result.ready) {
      console.log(`ready    ${result.id} (${result.migration})`);
    } else {
      console.log(`blocked  ${result.id} (${result.migration})`);
      for (const missing of result.missing)
        console.log(`         missing ${missing}`);
    }
  }
  return report.ready ? EXIT_CODES.ready : EXIT_CODES.blocked;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main(process.argv.slice(2));
}
