#!/usr/bin/env node
/**
 * Thin delegating entrypoint for the bundled skill copy.
 * Re-exports and runs the canonical recovery utility in scripts/recover-api.mjs
 * so the skill script cannot drift behind application schema and route updates.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../../../scripts/recover-api.mjs";

export * from "../../../scripts/recover-api.mjs";

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await main();
}
