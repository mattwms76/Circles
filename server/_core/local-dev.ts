import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalApiEnvironment } from "../../scripts/lib/local-bootstrap.mjs";

// Keep this separate from the production index/bundle. A static index import would
// evaluate ENV before the local loader; this dynamic import is the ordering boundary.
loadLocalApiEnvironment(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."),
);
void import("./index");
