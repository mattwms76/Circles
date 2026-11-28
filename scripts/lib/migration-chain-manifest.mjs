/**
 * Reads and validates operations/migrations/chain-manifest.json: the single declared apply order
 * for the migration chain. File names alone are not an order (0003 followed 0005 in the original
 * rollout, and 0016/0017 each name two files), so anything that applies, bundles or replays the
 * chain must read this list instead of sorting a directory.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const CHAIN_MANIFEST_PATH = "operations/migrations/chain-manifest.json";
const MIGRATION_DIRECTORY = "operations/migrations";
const FILE_PATTERN = /^(\d{4})_[a-z0-9_]+\.sql$/;
const RERUN_MODES = new Set(["idempotent", "refuses"]);

/** Returns a list of problems; an empty list means the manifest and directory agree exactly. */
export function chainManifestProblems(manifest, sqlFiles) {
  if (manifest?.format !== "circles-migration-chain-manifest-v1") {
    return ["unknown manifest format"];
  }
  const problems = [];
  const grandfathered = manifest.grandfathered_duplicate_prefixes ?? {};
  const listed = [];
  for (const entry of manifest.migrations ?? []) {
    const path = entry?.path ?? "";
    const name = path.slice(MIGRATION_DIRECTORY.length + 1);
    if (
      !path.startsWith(`${MIGRATION_DIRECTORY}/`) ||
      !FILE_PATTERN.test(name)
    ) {
      problems.push(`not a migration path: ${path}`);
      continue;
    }
    if (!RERUN_MODES.has(entry.rerun)) {
      problems.push(
        `${name}: rerun must be one of ${[...RERUN_MODES].join(", ")}`,
      );
    }
    listed.push(name);
  }

  const seen = new Set();
  for (const name of listed) {
    if (seen.has(name)) problems.push(`${name} is listed twice`);
    seen.add(name);
  }
  for (const name of sqlFiles) {
    if (!seen.has(name)) problems.push(`${name} is not in the manifest`);
  }
  for (const name of seen) {
    if (!sqlFiles.includes(name))
      problems.push(`${name} is listed but missing`);
  }

  // A shared numeric prefix is an ordering ambiguity. Only the historical pairs are tolerated,
  // and only in exactly the order recorded for them.
  const byPrefix = new Map();
  for (const name of sqlFiles) {
    const prefix = name.slice(0, 4);
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), name]);
  }
  for (const [prefix, names] of byPrefix) {
    if (names.length < 2) continue;
    const allowed = grandfathered[prefix];
    if (!allowed) {
      problems.push(
        `duplicate migration prefix ${prefix}: ${names.sort().join(", ")} (renumber the new file to the next free prefix)`,
      );
      continue;
    }
    const inManifestOrder = listed.filter((name) =>
      name.startsWith(`${prefix}_`),
    );
    if (
      allowed.length !== names.length ||
      JSON.stringify(inManifestOrder) !== JSON.stringify(allowed)
    ) {
      problems.push(
        `prefix ${prefix} must list exactly ${allowed.join(", ")} in that order`,
      );
    }
  }
  for (const prefix of Object.keys(grandfathered)) {
    if ((byPrefix.get(prefix) ?? []).length < 2) {
      problems.push(
        `grandfathered prefix ${prefix} no longer has duplicates; drop it`,
      );
    }
  }

  // New work is appended: each entry must be numbered above everything before it. The only
  // exceptions are the recorded historical ones, so nothing new can be slotted in early.
  const outOfOrder = new Set(manifest.historical_out_of_order ?? []);
  let highest = -1;
  for (const name of listed) {
    if (outOfOrder.has(name)) continue;
    const number = Number(name.slice(0, 4));
    const sharesGrandfatheredPrefix =
      number === highest && grandfathered[name.slice(0, 4)] !== undefined;
    if (number <= highest && !sharesGrandfatheredPrefix) {
      problems.push(`${name} is out of numeric order`);
    }
    highest = Math.max(highest, number);
  }
  for (const name of outOfOrder) {
    if (!seen.has(name))
      problems.push(`historical_out_of_order lists unknown ${name}`);
  }
  return problems;
}

export function listMigrationFiles(root) {
  return readdirSync(join(root, MIGRATION_DIRECTORY))
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

export function loadChainManifest(root) {
  const manifest = JSON.parse(
    readFileSync(join(root, CHAIN_MANIFEST_PATH), "utf8"),
  );
  const problems = chainManifestProblems(manifest, listMigrationFiles(root));
  if (problems.length) {
    throw new Error(
      `${CHAIN_MANIFEST_PATH} is inconsistent:\n- ${problems.join("\n- ")}`,
    );
  }
  return manifest;
}
